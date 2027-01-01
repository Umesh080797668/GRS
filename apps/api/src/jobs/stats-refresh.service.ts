import { Injectable, Logger, Optional } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CacheService } from '../common/cache/cache.service';
import { CacheTags } from '../common/cache/cache.policies';

export interface DriftReport {
  timestamp: string;
  totalFreshClients: number;
  totalSummaryClients: number;
  clientDrift: number;
  totalFreshHouseholds: number;
  totalSummaryHouseholds: number;
  householdDrift: number;
  passed: boolean;
}

@Injectable()
export class StatsRefreshService {
  private readonly logger = new Logger(StatsRefreshService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly cache?: CacheService,
  ) { }

  /**
   * Refreshes team_stats for all dirty teams (or all teams if forceAll),
   * then rolls up area_stats for gn, ds, district, and national scopes (M1.14 / Section 8.5).
   */
  async refreshStats(options?: {
    forceAll?: boolean;
  }): Promise<{ refreshedTeams: number; refreshedAt: Date }> {
    const refreshedAt = new Date();

    if (options?.forceAll) {
      await this.prisma.$executeRawUnsafe(
        `UPDATE "teams" SET "stats_dirty_at" = CURRENT_TIMESTAMP;`,
      );
    }

    // Call stored procedure to refresh dirty teams into team_stats
    let refreshedTeams = 0;
    try {
      const rows = await this.prisma.$queryRawUnsafe<
        Array<{ refresh_dirty_team_stats: any } | { count: any }>
      >(
        `SELECT public.refresh_dirty_team_stats()::text AS refresh_dirty_team_stats;`,
      );
      refreshedTeams = Number(
        (rows[0] as any)?.refresh_dirty_team_stats ??
        (rows[0] as any)?.count ??
        0,
      );
    } catch {
      await this.prisma.$executeRawUnsafe(
        `SELECT public.refresh_dirty_team_stats();`,
      );
    }

    // Clean up team_stats for deleted teams
    await this.prisma.$executeRawUnsafe(
      `DELETE FROM "team_stats" WHERE "team_id" NOT IN (SELECT "id" FROM "teams");`,
    );

    // Roll up team_stats into area_stats in a single atomic SQL operation
    await this.rollupAreaStats(refreshedAt);

    // Cached dashboards were built from the previous rollup.
    await this.cache?.invalidateTags([CacheTags.stats]);

    this.logger.log(
      `Refreshed ${refreshedTeams} team(s) and area stats at ${refreshedAt.toISOString()}`,
    );
    return { refreshedTeams, refreshedAt };
  }

  /**
   * Rolls up team_stats into area_stats across hierarchical levels: GN -> DS -> District -> National in a single query.
   */
  private async rollupAreaStats(refreshedAt: Date): Promise<void> {
    await this.prisma.$executeRawUnsafe(`
      -- Team totals plus houses with no team, so an area without teams is still listed.
      WITH source AS (
        SELECT "gn_id", "ds_id", "district_id", "houses_assigned", "houses_started", "houses_done", "clients_count", "epf_count", "etf_count", "aswesuma_count", "samurdhi_count", "special_needs_count"
        FROM "team_stats"
        UNION ALL
        SELECT h."gn_id", h."ds_id", h."district_id", COUNT(DISTINCT h."id")::int,
          (COUNT(DISTINCT h."id") FILTER (WHERE h."visit_status" IN ('in_progress', 'completed') OR h."finished_at" IS NOT NULL
            OR c."id" IS NOT NULL))::int,
          (COUNT(DISTINCT h."id") FILTER (WHERE h."visit_status" = 'completed' OR h."finished_at" IS NOT NULL))::int,
          COUNT(c."id")::int,
          (COUNT(c."id") FILTER (WHERE c."is_epf"))::int,
          (COUNT(c."id") FILTER (WHERE c."is_etf"))::int,
          (COUNT(c."id") FILTER (WHERE c."is_aswesuma"))::int,
          (COUNT(c."id") FILTER (WHERE c."is_samurdhi"))::int,
          (COUNT(c."id") FILTER (WHERE c."has_special_needs"))::int
        FROM "households" h
        LEFT JOIN "clients" c ON c."household_id" = h."id" AND c."deleted_at" IS NULL AND c."duplicate_of" IS NULL
        WHERE h."deleted_at" IS NULL AND h."team_id" IS NULL
        GROUP BY h."gn_id", h."ds_id", h."district_id"
      )
      INSERT INTO "area_stats" (
        "id",
        "area_type",
        "area_id",
        "houses_assigned",
        "houses_started",
        "houses_done",
        "clients_count",
        "epf_count",
        "etf_count",
        "aswesuma_count",
        "samurdhi_count",
        "special_needs_count",
        "refreshed_at"
      )
      SELECT
        gen_random_uuid(),
        'gn' AS "area_type",
        ts."gn_id"::text AS "area_id",
        COALESCE(SUM(ts."houses_assigned"), 0)::int,
        COALESCE(SUM(ts."houses_started"), 0)::int,
        COALESCE(SUM(ts."houses_done"), 0)::int,
        COALESCE(SUM(ts."clients_count"), 0)::int,
        COALESCE(SUM(ts."epf_count"), 0)::int,
        COALESCE(SUM(ts."etf_count"), 0)::int,
        COALESCE(SUM(ts."aswesuma_count"), 0)::int,
        COALESCE(SUM(ts."samurdhi_count"), 0)::int,
        COALESCE(SUM(ts."special_needs_count"), 0)::int,
        CURRENT_TIMESTAMP
      FROM source ts
      GROUP BY ts."gn_id"
      UNION ALL
      SELECT
        gen_random_uuid(),
        'ds' AS "area_type",
        ts."ds_id"::text AS "area_id",
        COALESCE(SUM(ts."houses_assigned"), 0)::int,
        COALESCE(SUM(ts."houses_started"), 0)::int,
        COALESCE(SUM(ts."houses_done"), 0)::int,
        COALESCE(SUM(ts."clients_count"), 0)::int,
        COALESCE(SUM(ts."epf_count"), 0)::int,
        COALESCE(SUM(ts."etf_count"), 0)::int,
        COALESCE(SUM(ts."aswesuma_count"), 0)::int,
        COALESCE(SUM(ts."samurdhi_count"), 0)::int,
        COALESCE(SUM(ts."special_needs_count"), 0)::int,
        CURRENT_TIMESTAMP
      FROM source ts
      GROUP BY ts."ds_id"
      UNION ALL
      SELECT
        gen_random_uuid(),
        'district' AS "area_type",
        ts."district_id"::text AS "area_id",
        COALESCE(SUM(ts."houses_assigned"), 0)::int,
        COALESCE(SUM(ts."houses_started"), 0)::int,
        COALESCE(SUM(ts."houses_done"), 0)::int,
        COALESCE(SUM(ts."clients_count"), 0)::int,
        COALESCE(SUM(ts."epf_count"), 0)::int,
        COALESCE(SUM(ts."etf_count"), 0)::int,
        COALESCE(SUM(ts."aswesuma_count"), 0)::int,
        COALESCE(SUM(ts."samurdhi_count"), 0)::int,
        COALESCE(SUM(ts."special_needs_count"), 0)::int,
        CURRENT_TIMESTAMP
      FROM source ts
      GROUP BY ts."district_id"
      UNION ALL
      SELECT
        gen_random_uuid(),
        'national' AS "area_type",
        'national' AS "area_id",
        COALESCE(SUM(ts."houses_assigned"), 0)::int,
        COALESCE(SUM(ts."houses_started"), 0)::int,
        COALESCE(SUM(ts."houses_done"), 0)::int,
        COALESCE(SUM(ts."clients_count"), 0)::int,
        COALESCE(SUM(ts."epf_count"), 0)::int,
        COALESCE(SUM(ts."etf_count"), 0)::int,
        COALESCE(SUM(ts."aswesuma_count"), 0)::int,
        COALESCE(SUM(ts."samurdhi_count"), 0)::int,
        COALESCE(SUM(ts."special_needs_count"), 0)::int,
        CURRENT_TIMESTAMP
      FROM source ts
      HAVING COUNT(*) > 0
      ON CONFLICT ("area_type", "area_id") DO UPDATE SET
        "houses_assigned" = EXCLUDED."houses_assigned",
        "houses_started" = EXCLUDED."houses_started",
        "houses_done" = EXCLUDED."houses_done",
        "clients_count" = EXCLUDED."clients_count",
        "epf_count" = EXCLUDED."epf_count",
        "etf_count" = EXCLUDED."etf_count",
        "aswesuma_count" = EXCLUDED."aswesuma_count",
        "samurdhi_count" = EXCLUDED."samurdhi_count",
        "special_needs_count" = EXCLUDED."special_needs_count",
        "refreshed_at" = EXCLUDED."refreshed_at";
    `);

    // The upsert never removes rows, so drop areas with no teams and no unassigned houses.
    await this.prisma.$executeRawUnsafe(`
      WITH live AS (
        SELECT "gn_id", "ds_id", "district_id" FROM "team_stats"
        UNION ALL
        SELECT "gn_id", "ds_id", "district_id" FROM "households"
        WHERE "deleted_at" IS NULL AND "team_id" IS NULL
      )
      DELETE FROM "area_stats" a
      WHERE (a."area_type" = 'gn' AND NOT EXISTS (SELECT 1 FROM live l WHERE l."gn_id"::text = a."area_id"))
         OR (a."area_type" = 'ds' AND NOT EXISTS (SELECT 1 FROM live l WHERE l."ds_id"::text = a."area_id"))
         OR (a."area_type" = 'district' AND NOT EXISTS (SELECT 1 FROM live l WHERE l."district_id"::text = a."area_id"))
         OR (a."area_type" = 'national' AND NOT EXISTS (SELECT 1 FROM live));
    `);
  }

  /**
   * Nightly drift check (M1.14 / Section 12.3):
   * Asserts that summary tables match fresh SQL counts exactly.
   * Drift must be zero.
   */
  async checkDrift(): Promise<DriftReport> {
    const freshClients = await this.prisma.client.count({
      where: { deletedAt: null, duplicateOf: null, teamId: { not: null } },
    });
    const freshHouseholds = await this.prisma.household.count({
      where: { deletedAt: null },
    });

    const summaryClientAgg = await this.prisma.teamStat.aggregate({
      _sum: { clientsCount: true, housesAssigned: true },
    });

    const nationalStat = await this.prisma.areaStat.findUnique({
      where: {
        areaType_areaId: {
          areaType: 'national',
          areaId: 'national',
        },
      },
    });

    const totalSummaryClients = summaryClientAgg._sum.clientsCount || 0;
    const totalSummaryHouseholds =
      nationalStat?.housesAssigned ??
      (summaryClientAgg._sum.housesAssigned || 0);

    const clientDrift = Math.abs(freshClients - totalSummaryClients);
    const householdDrift = Math.abs(freshHouseholds - totalSummaryHouseholds);

    const passed = clientDrift === 0 && householdDrift === 0;

    const report: DriftReport = {
      timestamp: new Date().toISOString(),
      totalFreshClients: freshClients,
      totalSummaryClients,
      clientDrift,
      totalFreshHouseholds: freshHouseholds,
      totalSummaryHouseholds,
      householdDrift,
      passed,
    };

    if (!passed) {
      this.logger.warn(
        `DRIFT DETECTED: clientDrift=${clientDrift}, householdDrift=${householdDrift}`,
      );
    } else {
      this.logger.log(
        `Nightly drift check PASSED: ZERO drift (fresh=${freshClients}, summary=${totalSummaryClients})`,
      );
    }

    return report;
  }

  /**
   * Executes public.purge_expired_data() stored procedure (simulating pg_cron grs_data_purge_job).
   * Purges expired refresh tokens, old rate limits, expired email codes, and old import staging/batches.
   */
  async purgeExpiredData(): Promise<any> {
    try {
      const rows = await this.prisma.$queryRawUnsafe<any[]>(
        `SELECT public.purge_expired_data() AS result;`,
      );
      return rows?.[0]?.result ?? null;
    } catch {
      await this.prisma.$executeRawUnsafe(
        `SELECT public.purge_expired_data();`,
      );
      return null;
    }
  }
}
