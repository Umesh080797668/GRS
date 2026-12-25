import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { ScopeService } from '../common/scope/scope.service';
import { ScopeContext } from '../common/scope/scope.types';
import { RecordVisitsDto } from './visit.dto';
import { COLUMNS, CoverageRow, scopeSql, shapeCoverage } from './coverage';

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
}
