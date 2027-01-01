import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { RateLimitService } from '../config/rate-limit.service';
import { errorMessage } from '../common/util/errors';

/** How often one API instance looks for due work. */
const CHECK_EVERY_MS = 10 * 60_000;

/**
 * Does, from the API, the two jobs that otherwise need pg_cron: deleting GPS locations older than
 * 180 days and refreshing the national coverage rollup. Both are safe to run alongside pg_cron.
 * The shared rate limiter lets only one instance do each job per period.
 */
@Injectable()
export class MaintenanceService {
  private readonly logger = new Logger(MaintenanceService.name);
  private nextCheck = 0;

  constructor(
    private readonly prisma: PrismaService,
    private readonly rateLimit: RateLimitService,
  ) { }

  /** Returns immediately unless a check is due. Never throws. */
  async runIfDue(now = Date.now()): Promise<void> {
    if (now < this.nextCheck) return;
    this.nextCheck = now + CHECK_EVERY_MS;
    await this.job('location-purge', 86_400, () =>
      this.prisma.$queryRaw`SELECT grs_purge_client_locations()::text`,
    );
    await this.job('coverage-refresh', 600, async () => {
      const [rollup] = await this.prisma.$queryRaw<{ stale: boolean | null }[]>`
        SELECT max(as_of) < now() - interval '15 minutes' AS stale
        FROM household_coverage_national`;
      // null: the rollup is empty, so it may have been built before there were houses.
      if (rollup?.stale === false) return;
      await this.prisma
        .$executeRaw`REFRESH MATERIALIZED VIEW CONCURRENTLY household_coverage_national`;
    });
  }

  private async job(
    name: string,
    everySeconds: number,
    run: () => Promise<unknown>,
  ): Promise<void> {
    try {
      const key = `maintenance:${name}`;
      const gate = await this.rateLimit.checkRateLimit(key, 1, everySeconds);
      if (gate.allowed) await run();
    } catch (err: unknown) {
      this.logger.warn(`${name} failed: ${errorMessage(err)}`);
    }
  }
}
