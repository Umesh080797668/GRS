import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { ScopeService } from '../common/scope/scope.service';
import { ScopeContext, UserRole } from '../common/scope/scope.types';
import { RecordVisitsDto } from './visit.dto';
import { COLUMNS, CoverageRow, scopeSql, shapeCoverage } from './coverage';
import { AreaInput, planRedeployment, REDEPLOY_NOTE } from './redeployment';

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
        visitedAt: new Date(v.visitedAt),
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
    return planRedeployment([...areas.values()]);
  }
}
