import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { errorMessage } from '../common/util/errors';
import type { HeartbeatDto } from './dto/heartbeat.dto';

const HOUR_MS = 3_600_000;
/** A plain keep-alive (no status) rewrites the row at most this often. */
const TOUCH_EVERY_MS = 15 * 60_000;
const INSTALL_ID_RE = /^[A-Za-z0-9-]{16,64}$/;
const VERSION_RE = /^\d+(\.\d+){0,3}([+-][0-9A-Za-z.]+)?$/;
const ERROR_CODE_RE = /^[A-Z][A-Z0-9_]{0,63}$/;
const FLAVORS = ['full', 'sda', 'dc', 'cdc', 'team'];
const MAX_ROWS = 5000;
const MAX_RETURNED = 500;

export const DEVICE_PROBLEMS = ['silent', 'stuck', 'outdated'] as const;
export type DeviceProblem = (typeof DEVICE_PROBLEMS)[number];
export type DeviceArea = { dsId?: string; districtId?: string };

export interface DeviceHealthView {
  user_code: string;
  full_name: string;
  role: string;
  install_id: string;
  app_version: string | null;
  flavor: string | null;
  last_seen_at: string;
  last_sync_at: string | null;
  free_storage_mb: number | null;
  battery_percent: number | null;
  queue_count: number | null;
  last_error_code: string | null;
  problems: DeviceProblem[];
}

export interface DeviceHealthReport {
  generated_at: string;
  silent_after_hours: number;
  stuck_after_hours: number;
  summary: { total: number } & Record<DeviceProblem, number>;
  devices: DeviceHealthView[];
  truncated: boolean;
}

const hours = (raw: string | undefined, fallback: number) =>
  Number(raw) > 0 ? Number(raw) : fallback;

export function deviceThresholds() {
  return {
    silentHours: hours(process.env.DEVICE_SILENT_HOURS, 72),
    stuckHours: hours(process.env.DEVICE_STUCK_HOURS, 24),
  };
}

/** Negative when a is older than b. Build suffixes are ignored. */
export function compareVersions(a: string, b: string): number {
  const parts = (v: string) =>
    v
      .split(/[+-]/)[0]
      .split('.')
      .map((n) => parseInt(n, 10) || 0);
  const [x, y] = [parts(a), parts(b)];
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const diff = (x[i] ?? 0) - (y[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

export function deviceProblems(
  row: {
    lastSeenAt: Date;
    lastSyncAt: Date | null;
    queueCount: number | null;
    queueSince: Date | null;
    appVersion: string | null;
  },
  latestVersion: string | null,
  now: Date,
  limits = deviceThresholds(),
): DeviceProblem[] {
  const olderThan = (at: Date, h: number) =>
    now.getTime() - at.getTime() > h * HOUR_MS;
  const problems: DeviceProblem[] = [];
  if (olderThan(row.lastSeenAt, limits.silentHours)) problems.push('silent');
  // Stuck: something has waited the whole period and nothing was synced in it.
  if (
    (row.queueCount ?? 0) > 0 &&
    row.queueSince &&
    olderThan(row.queueSince, limits.stuckHours) &&
    (!row.lastSyncAt || olderThan(row.lastSyncAt, limits.stuckHours))
  )
    problems.push('stuck');
  if (
    row.appVersion &&
    latestVersion &&
    compareVersions(row.appVersion, latestVersion) < 0
  )
    problems.push('outdated');
  return problems;
}

const int = (v: unknown, max: number): number | null =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0
    ? Math.min(Math.round(v), max)
    : null;

const match = (v: unknown, re: RegExp, max: number): string | null =>
  typeof v === 'string' && v.length <= max && re.test(v) ? v : null;

/** Stores what phones report about themselves and answers which of them need support. */
@Injectable()
export class DeviceHealthService {
  private readonly logger = new Logger(DeviceHealthService.name);

  constructor(private readonly prisma: PrismaService) { }

  /** Never throws: the keep-alive it rides on must succeed regardless. */
  async record(
    profileId: string,
    dto: HeartbeatDto,
    headers: { installId?: string; appVersion?: string },
    now = new Date(),
  ): Promise<void> {
    try {
      const fromBody =
        typeof dto.deviceId === 'string'
          ? dto.deviceId.replace(/^mobile-/, '')
          : undefined;
      const installId = match(
        headers.installId ?? fromBody,
        INSTALL_ID_RE,
        64,
      )?.toLowerCase();
      if (!installId) return; // Nothing to tell this phone apart by.

      const version = match(
        dto.appVersion ?? headers.appVersion,
        VERSION_RE,
        32,
      );
      const flavor =
        typeof dto.flavor === 'string' && FLAVORS.includes(dto.flavor)
          ? dto.flavor
          : null;
      // The phone sends an age, not a time, so a wrong phone clock does not matter.
      const age = int(dto.lastSyncAgeSeconds, 10 * 365 * 86_400);
      const syncedAt =
        age === null ? null : new Date(now.getTime() - age * 1000);
      const storage = int(dto.freeStorageMb, 2_000_000_000);
      const battery = int(dto.batteryPercent, 100);
      const queue = int(dto.queueCount, 1_000_000);
      // '' clears the stored code; anything that is not a code (free text) is ignored.
      const error =
        dto.lastErrorCode === ''
          ? ''
          : match(dto.lastErrorCode, ERROR_CODE_RE, 64);
      const hasStatus =
        queue !== null ||
        syncedAt !== null ||
        error !== null ||
        storage !== null ||
        battery !== null;
      const touchBefore = new Date(now.getTime() - TOUCH_EVERY_MS);

      await this.prisma.$executeRaw`
        INSERT INTO device_status AS d (profile_id, install_id, app_version, flavor, last_sync_at, free_storage_mb,
          battery_percent, queue_count, queue_since, last_error_code, first_seen_at, last_seen_at)
        VALUES (${profileId}::uuid, ${installId}, ${version}::text, ${flavor}::text, ${syncedAt}::timestamptz,
          ${storage}::int, ${battery}::int, ${queue}::int,
          CASE WHEN ${queue}::int > 0 THEN ${now}::timestamptz END,
          NULLIF(${error}::text, ''), ${now}::timestamptz, ${now}::timestamptz)
        ON CONFLICT (profile_id, install_id) DO UPDATE SET
          app_version = COALESCE(EXCLUDED.app_version, d.app_version),
          flavor = COALESCE(EXCLUDED.flavor, d.flavor),
          last_sync_at = GREATEST(d.last_sync_at, EXCLUDED.last_sync_at),
          free_storage_mb = COALESCE(EXCLUDED.free_storage_mb, d.free_storage_mb),
          battery_percent = COALESCE(EXCLUDED.battery_percent, d.battery_percent),
          queue_count = COALESCE(EXCLUDED.queue_count, d.queue_count),
          queue_since = CASE
            WHEN EXCLUDED.queue_count IS NULL THEN d.queue_since
            WHEN EXCLUDED.queue_count = 0 THEN NULL
            ELSE COALESCE(d.queue_since, EXCLUDED.last_seen_at) END,
          last_error_code = CASE WHEN ${error}::text IS NULL THEN d.last_error_code ELSE EXCLUDED.last_error_code END,
          last_seen_at = EXCLUDED.last_seen_at
        WHERE ${hasStatus}::boolean
          OR d.last_seen_at < ${touchBefore}::timestamptz
          OR d.app_version IS DISTINCT FROM COALESCE(EXCLUDED.app_version, d.app_version)`;
    } catch (err: unknown) {
      this.logger.warn(`Device status not saved: ${errorMessage(err)}`);
    }
  }

  /** Phones of active accounts in an area ({} is national). Staff details only. */
  async report(
    area: DeviceArea,
    problem?: DeviceProblem,
    now = new Date(),
  ): Promise<DeviceHealthReport> {
    const limits = deviceThresholds();
    const [rows, latest] = await Promise.all([
      this.prisma.deviceStatus.findMany({
        where: { profile: { isActive: true, ...area } },
        include: {
          profile: { select: { userCode: true, fullName: true, role: true } },
        },
        orderBy: { lastSeenAt: 'desc' },
        take: MAX_ROWS + 1,
      }),
      this.latestVersions(),
    ]);

    // A shared phone: once someone else has used it since, an earlier account's row matters only if it still
    // has records waiting on that phone. Rows are newest first.
    const seenPhones = new Set<string>();
    const views: DeviceHealthView[] = [];
    for (const row of rows.slice(0, MAX_ROWS)) {
      const superseded = seenPhones.has(row.installId);
      seenPhones.add(row.installId);
      if (superseded && !row.queueCount) continue;
      views.push({
        user_code: row.profile.userCode,
        full_name: row.profile.fullName,
        role: row.profile.role,
        install_id: row.installId,
        app_version: row.appVersion,
        flavor: row.flavor,
        last_seen_at: row.lastSeenAt.toISOString(),
        last_sync_at: row.lastSyncAt?.toISOString() ?? null,
        free_storage_mb: row.freeStorageMb,
        battery_percent: row.batteryPercent,
        queue_count: row.queueCount,
        last_error_code: row.lastErrorCode,
        problems: deviceProblems(row, latest(row.flavor), now, limits),
      });
    }

    const count = (p: DeviceProblem) =>
      views.filter((v) => v.problems.includes(p)).length;
    // Phones with problems first, so the cap never hides one behind healthy phones.
    const matching = (
      problem ? views.filter((v) => v.problems.includes(problem)) : views
    ).sort((a, b) => b.problems.length - a.problems.length);
    return {
      generated_at: now.toISOString(),
      silent_after_hours: limits.silentHours,
      stuck_after_hours: limits.stuckHours,
      summary: {
        total: views.length,
        silent: count('silent'),
        stuck: count('stuck'),
        outdated: count('outdated'),
      },
      devices: matching.slice(0, MAX_RETURNED),
      truncated: rows.length > MAX_ROWS || matching.length > MAX_RETURNED,
    };
  }

  /** Newest published version per flavor; the `latest_version` setting when none is published. */
  private async latestVersions(): Promise<
    (flavor: string | null) => string | null
  > {
    const [releases, setting] = await Promise.all([
      this.prisma.appRelease.findMany({
        select: { version: true, flavor: true },
      }),
      this.prisma.appSetting.findUnique({ where: { key: 'latest_version' } }),
    ]);
    const newest = new Map<string, string>();
    for (const r of releases) {
      const current = newest.get(r.flavor);
      if (!current || compareVersions(r.version, current) > 0)
        newest.set(r.flavor, r.version);
    }
    const fallback = typeof setting?.value === 'string' ? setting.value : null;
    return (flavor) => newest.get(flavor ?? 'full') ?? fallback;
  }
}
