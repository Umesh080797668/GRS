import { ForbiddenException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { ScopeService } from '../common/scope/scope.service';
import { ScopeContext, UserRole } from '../common/scope/scope.types';
import { RecordVisitsDto, SetTargetsDto } from './visit.dto';
import { COLUMNS, CoverageRow, scopeSql, shapeCoverage } from './coverage';
import { AreaInput, planRedeployment, REDEPLOY_NOTE } from './redeployment';
import { Activity, Pace, planForecast, WINDOW_DAYS } from './forecast';

const LATEST_PAGE = 500;

@Injectable()
export class VisitService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly scopeService: ScopeService,
  ) { }

  /** Safe to send again: a visit already stored is skipped and still reported as ok. */
  async record(user: ScopeContext, dto: RecordVisitsDto) {
    const allowed = await this.prisma.household.findMany({
      where: this.scopeService.combineConditions(
        this.scopeService.getHouseholdScopeFilter(user),
        { id: { in: dto.visits.map((v) => v.householdId) } },
      ),
      select: { id: true },
    });
    const ids = new Set(allowed.map((h) => h.id));
    const accepted = dto.visits.filter((v) => ids.has(v.householdId));
    await this.prisma.householdVisit.createMany({
      data: accepted.map((v) => ({
        id: v.id,
        householdId: v.householdId,
        outcome: v.outcome,
        // A fast phone clock must not outrank every later visit.
        visitedAt: new Date(Math.min(Date.parse(v.visitedAt), Date.now())),
        missedCount: v.outcome === 'partly' ? v.missedCount : null,
        missedReason: v.outcome === 'partly' ? v.missedReason : null,
        revisitAt: v.revisitAt ? new Date(v.revisitAt) : null,
        recordedBy: user.userId,
      })),
      skipDuplicates: true,
    });
    return {
      results: dto.visits.map((v) => ({
        id: v.id,
        status: ids.has(v.householdId) ? 'ok' : 'rejected',
      })),
    };
  }

  /**
   * The newest visit of each visited house in the caller's area, a page of houses at a time.
   * Who made the visit is not returned.
   */
  async latest(user: ScopeContext, after?: string) {
    const houses = await this.prisma.household.findMany({
      where: this.scopeService.combineConditions(
        this.scopeService.getHouseholdScopeFilter(user),
        { visits: { some: {} }, ...(after ? { id: { gt: after } } : {}) },
      ),
      orderBy: { id: 'asc' },
      take: LATEST_PAGE,
      select: {
        id: true,
        visits: {
          orderBy: { visitedAt: 'desc' },
          take: 1,
          select: {
            id: true,
            householdId: true,
            outcome: true,
            visitedAt: true,
            missedCount: true,
            missedReason: true,
            revisitAt: true,
          },
        },
      },
    });
    return {
      visits: houses.flatMap((h) => h.visits),
      next: houses.length === LATEST_PAGE ? houses[houses.length - 1].id : null,
    };
  }

  /**
   * Totals only: nothing is grouped by collector. The database does the adding up.
   * National callers read the rollup; if it has stopped refreshing, they get the live query.
   */
  async coverage(user: ScopeContext) {
    const filter = this.scopeService.getHouseholdScopeFilter(user);
    const columns = Prisma.raw(
      COLUMNS.map((c) => `sum(${c})::int AS ${c}`).join(', '),
    );
    const national = Object.keys(filter).every((k) => k === 'deletedAt');
    if (national) {
      const rows = await this.prisma.$queryRaw<
        (CoverageRow & { as_of: Date })[]
      >(
        Prisma.sql`SELECT c.*, g.gn_name, g.gn_number FROM household_coverage_national c
          JOIN gn_divisions g ON g.id = c.gn_id
          WHERE c.as_of > now() - interval '30 minutes'`,
      );
      if (rows.length) return { asOf: rows[0].as_of, ...shapeCoverage(rows) };
    }
    const rows = await this.prisma.$queryRaw<CoverageRow[]>(
      Prisma.sql`SELECT c.*, g.gn_name, g.gn_number FROM (
          SELECT gn_id, ${columns} FROM household_coverage_rows
          WHERE ${scopeSql(filter)} GROUP BY gn_id
        ) c JOIN gn_divisions g ON g.id = c.gn_id`,
    );
    return { asOf: null, ...shapeCoverage(rows) };
  }

  /** Suggestions only. Each move is applied through POST /accounts/:id/assign. */
  async redeployment(user: ScopeContext) {
    return planRedeployment(await this.loadAreas(user));
  }

  /** Which areas will miss their deadline, and what would prevent it. */
  async forecast(user: ScopeContext) {
    const areas = await this.loadAreas(user);
    const gnIds = areas.map((a) => a.gnId);
    // Sri Lanka has no daylight saving: always UTC+5:30.
    const today = new Date(Date.now() + 5.5 * 3_600_000)
      .toISOString()
      .slice(0, 10);
    const targets = await this.prisma.gnTarget.findMany({
      where: { gnId: { in: gnIds } },
    });
    return planForecast(
      areas,
      await this.paces(gnIds, today),
      new Map(
        targets.map((t) => [t.gnId, t.deadline.toISOString().slice(0, 10)]),
      ),
      today,
    );
  }

  async setTargets(user: ScopeContext, dto: SetTargetsDto) {
    // Throws for an SDA with no DS division.
    this.scopeService.getHouseholdScopeFilter(user);
    const gnIds = [...new Set(dto.gnIds)];
    const allowed = await this.prisma.gnDivision.count({
      where: {
        id: { in: gnIds },
        ...(user.role === UserRole.super_admin ? {} : { dsId: user.dsId! }),
      },
    });
    if (allowed !== gnIds.length) {
      throw new ForbiddenException('An area is outside your division');
    }
    const remove = this.prisma.gnTarget.deleteMany({
      where: { gnId: { in: gnIds } },
    });
    if (dto.deadline === null) {
      await remove;
    } else {
      const deadline = new Date(dto.deadline);
      await this.prisma.$transaction([
        remove,
        this.prisma.gnTarget.createMany({
          data: gnIds.map((gnId) => ({ gnId, deadline, setBy: user.userId })),
        }),
      ]);
    }
    return { updated: gnIds.length };
  }

  /**
   * Recent progress per area. A house counts once, on the first day it reached a final outcome.
   * Recorder ids only measure agent-days; nothing about one collector leaves the API.
   */
  private async paces(gnIds: string[], today: string) {
    const paces = new Map<string, Pace>();
    if (!gnIds.length) return paces;
    const ids = Prisma.join(gnIds.map((id) => Prisma.sql`${id}::uuid`));
    const since = Prisma.sql`(${today}::date - ${WINDOW_DAYS - 1}::int)`;
    const day = Prisma.sql`(v.visited_at AT TIME ZONE 'Asia/Colombo')::date`;
    const houses = await this.prisma.$queryRaw<
      { gn_id: string; started: string | null; finished: number }[]
    >(
      Prisma.sql`SELECT h.gn_id, min(f.started)::text AS started,
          count(*) FILTER (WHERE s.last_outcome IN ('interviewed','refused','vacant')
            AND f.done >= ${since})::int AS finished
        FROM households h
          JOIN household_visit_stats s ON s.household_id = h.id
          CROSS JOIN LATERAL (
            SELECT min(${day}) AS started,
              min(${day}) FILTER (WHERE v.outcome IN ('interviewed','refused','vacant')) AS done
            FROM household_visits v WHERE v.household_id = h.id
          ) f
        WHERE h.deleted_at IS NULL AND h.gn_id IN (${ids})
        GROUP BY h.gn_id`,
    );
    const activity = await this.prisma.$queryRaw<
      ({ gn_id: string } & Activity)[]
    >(
      Prisma.sql`SELECT h.gn_id, v.recorded_by AS recorder,
          min(${day})::text AS first, max(${day})::text AS last
        FROM household_visits v JOIN households h ON h.id = v.household_id
        WHERE h.deleted_at IS NULL AND h.gn_id IN (${ids}) AND ${day} >= ${since}
        GROUP BY h.gn_id, v.recorded_by`,
    );
    for (const h of houses) {
      paces.set(h.gn_id, {
        finished: h.finished,
        started: h.started,
        activity: activity.filter((a) => a.gn_id === h.gn_id),
      });
    }
    return paces;
  }

  /** Every area in the caller's division(s), with its teams, agents and houses left. */
  private async loadAreas(user: ScopeContext): Promise<AreaInput[]> {
    // Throws for an SDA with no DS division, so the query below is never widened.
    this.scopeService.getHouseholdScopeFilter(user);
    const where =
      user.role === UserRole.super_admin
        ? Prisma.sql`c.deleted_at IS NULL`
        : Prisma.sql`c.deleted_at IS NULL AND c.ds_id = ${user.dsId}::uuid`;
    const rows = await this.prisma.$queryRaw<
      {
        gn_id: string;
        ds_id: string;
        gn_name: string;
        gn_number: string;
        ds_name: string;
        district_name: string;
        team_id: string | null;
        households: number;
        remaining: number;
      }[]
    >(
      Prisma.sql`SELECT c.gn_id, g.ds_id, g.gn_name, g.gn_number, c.team_id,
          s.name_en AS ds_name, d.name_en AS district_name,
          sum(c.households)::int AS households,
          sum(c.partly + c.nobody_home + c.no_visit)::int AS remaining
        FROM household_coverage_rows c JOIN gn_divisions g ON g.id = c.gn_id
          JOIN divisional_secretariats s ON s.id = g.ds_id
          JOIN districts d ON d.id = s.district_id
        WHERE ${where}
        GROUP BY c.gn_id, g.ds_id, g.gn_name, g.gn_number, c.team_id, s.name_en, d.name_en`,
    );
    const gnIds = [...new Set(rows.map((r) => r.gn_id))];
    const teams = await this.prisma.team.findMany({
      where: { gnId: { in: gnIds } },
      select: { id: true, gnId: true, teamNo: true, maxMembers: true },
      orderBy: { teamNo: 'asc' },
    });
    const agents = await this.prisma.profile.findMany({
      where: {
        role: UserRole.team_member,
        isActive: true,
        teamId: { in: teams.map((t) => t.id) },
      },
      select: { id: true, fullName: true, userCode: true, teamId: true },
      orderBy: { userCode: 'asc' },
    });
    const movedThisWeek = await this.prisma.accountAssignment.findMany({
      where: {
        profileId: { in: agents.map((a) => a.id) },
        note: REDEPLOY_NOTE,
        validFrom: { gte: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000) },
      },
      select: { profileId: true },
    });
    const moved = new Set(movedThisWeek.map((m) => m.profileId));

    const areas = new Map<string, AreaInput>();
    for (const r of rows) {
      const area = areas.get(r.gn_id) ?? {
        gnId: r.gn_id,
        dsId: r.ds_id,
        gnName: `${r.gn_name} (${r.gn_number})`,
        name: r.gn_name,
        dsName: r.ds_name,
        districtName: r.district_name,
        households: 0,
        remaining: 0,
        teams: teams
          .filter((t) => t.gnId === r.gn_id)
          .map((t) => ({
            id: t.id,
            teamNo: t.teamNo,
            maxMembers: t.maxMembers,
            remaining: 0,
            agents: agents
              .filter((a) => a.teamId === t.id)
              .map((a) => ({
                id: a.id,
                name: `${a.fullName} (${a.userCode})`,
                movable: !moved.has(a.id),
              })),
          })),
      };
      area.households += r.households;
      area.remaining += r.remaining;
      const team = area.teams.find((t) => t.id === r.team_id);
      if (team) team.remaining = r.remaining;
      areas.set(r.gn_id, area);
    }
    return [...areas.values()];
  }
}
