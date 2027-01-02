import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { RateLimitService } from '../config/rate-limit.service';
import { errorMessage } from '../common/util/errors';
import { ExportStorageService } from './export-storage.service';
import { DailyReportService } from './daily-report.service';
import { DeviceAlertService } from './device-alert.service';

/** How often one API instance looks for due work. */
const CHECK_EVERY_MS = 10 * 60_000;
/** Same period as the access log. */
const DOWNLOAD_LOG_DAYS = 400;
/** A phone silent this long has been replaced or reinstalled. */
const DEVICE_STATUS_DAYS = 180;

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
    private readonly storage?: ExportStorageService,
    private readonly reports?: DailyReportService,
    private readonly deviceAlerts?: DeviceAlertService,
  ) { }

  /** Returns immediately unless a check is due. Never throws. */
  async runIfDue(now = Date.now()): Promise<void> {
    if (now < this.nextCheck) return;
    this.nextCheck = now + CHECK_EVERY_MS;
    await this.job('location-purge', 86_400, () =>
      this.prisma.$queryRaw`SELECT grs_purge_client_locations()::text`,
    );
    await this.job('export-expiry', 3600, () => this.expireExports(new Date(now)));
    await this.job('export-download-retention', 86_400, async () =>
      this.prisma.exportDownload?.deleteMany({
        where: { at: { lt: new Date(now - DOWNLOAD_LOG_DAYS * 86_400_000) } },
      }),
    );
    await this.job('device-status-retention', 86_400, async () =>
      this.prisma.deviceStatus?.deleteMany({
        where: { lastSeenAt: { lt: new Date(now - DEVICE_STATUS_DAYS * 86_400_000) } },
      }),
    );
    await this.job('device-alerts', 3600, async () => this.deviceAlerts?.runIfDue(new Date(now)));
    // Gated inside: it claims its own daily and cooldown slots.
    await this.job('reports', 600, async () => this.reports?.runIfDue(new Date(now)));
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

  /** Deletes export files past their expiry, whether or not anyone opens the job again. */
  private async expireExports(now: Date): Promise<void> {
    // Requests nobody decided, and approved jobs no worker picked up.
    await this.prisma.exportJob?.updateMany({
      where: { status: { in: ['pending_approval', 'queued'] }, expiresAt: { lte: now } },
      data: { status: 'expired' },
    });
    if (!this.storage?.isConfigured()) return;
    const due = await this.prisma.exportJob.findMany({
      where: { status: 'done', expiresAt: { lte: now } },
      select: { id: true, filePath: true },
      take: 100,
    });
    for (const job of due) {
      if (job.filePath) await this.storage.deleteObject(job.filePath);
      await this.prisma.exportJob.update({ where: { id: job.id }, data: { status: 'expired' } });
    }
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
