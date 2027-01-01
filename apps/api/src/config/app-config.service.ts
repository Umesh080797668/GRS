import { Injectable, Optional } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CacheService } from '../common/cache/cache.service';
import { CacheNamespaces, CacheTags } from '../common/cache/cache.policies';

export interface AppConfig {
  minSupportedVersion: string;
  latestVersion: string;
  agentCanEditSynced: boolean;
  syncJitterMaxS: number;
  syncBatchMax: number;
  apkDownloadUrl: string;
  initialPasswordTtlDays: number;
  webEntryRoles: string[];
  consentVersion: string;
  platformLocked: boolean;
  areaLocks: Record<string, boolean>;
  features: {
    webDataEntry: boolean;
    export: boolean;
    import: boolean;
  };
  pausedForms: string[];
}

const DEFAULT_WEB_ENTRY_ROLES = ['cdc_secretary', 'sda', 'admin'];

@Injectable()
export class AppConfigService {
  private readonly cache: CacheService;

  constructor(
    private readonly prisma: PrismaService,
    @Optional() cache?: CacheService,
  ) {
    // This service always cached its config (10 s); without an injected engine it keeps doing so locally.
    this.cache = cache ?? CacheService.local();
  }

  /**
   * Returns current application configuration including sync pacing and version gates.
   */
  async getConfig(): Promise<AppConfig> {
    if (typeof this.prisma.appSetting?.findMany === 'function') {
      try {
        // Shared by every instance through the cache engine; writes to app_settings invalidate the
        // `config` tag (Prisma hook, and explicitly in updateSetting), so changes apply promptly.
        return await this.cache.getOrLoad(CacheNamespaces.config, ['app'], async () => {
          const keys = [
            'min_supported_version',
            'latest_version',
            'agent_can_edit_synced',
            'sync_jitter_max_s',
            'sync_batch_max',
            'apk_download_url',
            'initial_password_ttl_days',
            'web_data_entry_enabled',
            'web_entry_roles',
            'consent_version',
            'platform_locked',
          ];
          const rows = await this.prisma.appSetting.findMany({
            where: {
              OR: [
                { key: { in: keys } },
                { key: { startsWith: 'flag:' } },
                { key: { startsWith: 'gn_lock:' } },
                { key: { startsWith: 'ds_lock:' } },
                { key: { startsWith: 'district_lock:' } },
              ],
            },
          });
          const map = new Map<string, unknown>(rows.map((r) => [r.key, r.value]));
          const areaLocks: Record<string, boolean> = {};
          for (const row of rows) {
            if (
              row.key.startsWith('gn_lock:') ||
              row.key.startsWith('ds_lock:') ||
              row.key.startsWith('district_lock:')
            ) {
              if (row.value === true || row.value === 'true') {
                areaLocks[row.key] = true;
              }
            }
          }
          const config = this.buildConfigFromValues({
            min_supported_version: map.get('min_supported_version') ?? '1.0.0',
            latest_version: map.get('latest_version') ?? '1.0.0',
            agent_can_edit_synced: map.get('agent_can_edit_synced') ?? false,
            sync_jitter_max_s: map.get('sync_jitter_max_s') ?? 120,
            sync_batch_max: map.get('sync_batch_max') ?? 50,
            apk_download_url:
              map.get('apk_download_url') ??
              (process.env.APK_DOWNLOAD_URL || '/v1/releases/download'),
            initial_password_ttl_days: map.get('initial_password_ttl_days') ?? 30,
            web_data_entry_enabled: map.get('web_data_entry_enabled') ?? false,
            web_entry_roles:
              map.get('web_entry_roles') ?? DEFAULT_WEB_ENTRY_ROLES,
            consent_version: map.get('consent_version') ?? 'consent.v1',
            platform_locked: map.get('platform_locked') ?? false,
            area_locks: areaLocks,
          });
          const off = rows.filter((r) => r.key.startsWith('flag:') && r.value === false).map((r) => r.key);
          return {
            ...config,
            features: { ...config.features, export: !off.includes('flag:export'), import: !off.includes('flag:import') },
            pausedForms: off.filter((k) => k.startsWith('flag:form:')).map((k) => k.slice('flag:form:'.length)),
          };
        });
      } catch {
        return this.buildConfigFromValues({});
      }
    }

    const [
      minVerSetting,
      latestVerSetting,
      agentCanEditSetting,
      syncJitterSetting,
      syncBatchSetting,
      apkUrlSetting,
      ttlDaysSetting,
      webEntrySetting,
      webRolesSetting,
      consentVerSetting,
    ] = await Promise.all([
      this.getSetting<unknown>('min_supported_version', '1.0.0'),
      this.getSetting<unknown>('latest_version', '1.0.0'),
      this.getSetting<unknown>('agent_can_edit_synced', false),
      this.getSetting<unknown>('sync_jitter_max_s', 120),
      this.getSetting<unknown>('sync_batch_max', 50),
      this.getSetting<unknown>(
        'apk_download_url',
        process.env.APK_DOWNLOAD_URL || '/v1/releases/download',
      ),
      this.getSetting<unknown>('initial_password_ttl_days', 30),
      this.getSetting<unknown>('web_data_entry_enabled', false),
      this.getSetting<unknown>('web_entry_roles', DEFAULT_WEB_ENTRY_ROLES),
      this.getSetting<unknown>('consent_version', 'consent.v1'),
    ]);

    return this.buildConfigFromValues({
      min_supported_version: minVerSetting,
      latest_version: latestVerSetting,
      agent_can_edit_synced: agentCanEditSetting,
      sync_jitter_max_s: syncJitterSetting,
      sync_batch_max: syncBatchSetting,
      apk_download_url: apkUrlSetting,
      initial_password_ttl_days: ttlDaysSetting,
      web_data_entry_enabled: webEntrySetting,
      web_entry_roles: webRolesSetting,
      consent_version: consentVerSetting,
    });
  }

  private buildConfigFromValues(values: Record<string, unknown>): AppConfig {
    const webRolesSetting = values.web_entry_roles;
    const webEntryRoles = Array.isArray(webRolesSetting)
      ? webRolesSetting.map((role) => String(role))
      : DEFAULT_WEB_ENTRY_ROLES;
    const webEntrySetting = values.web_data_entry_enabled ?? false;

    const toNumberVal = (val: unknown, fallback: number): number =>
      val === undefined || val === null ? fallback : Number(val);

    return {
      minSupportedVersion: this.asString(values.min_supported_version, '1.0.0'),
      latestVersion: this.asString(values.latest_version, '1.0.0'),
      agentCanEditSynced: Boolean(values.agent_can_edit_synced ?? false),
      syncJitterMaxS: toNumberVal(values.sync_jitter_max_s, 120),
      syncBatchMax: toNumberVal(values.sync_batch_max, 50),
      apkDownloadUrl: this.asString(
        values.apk_download_url,
        process.env.APK_DOWNLOAD_URL || '/v1/releases/download',
      ),
      initialPasswordTtlDays: toNumberVal(values.initial_password_ttl_days, 30),
      webEntryRoles,
      consentVersion: this.asString(values.consent_version, 'consent.v1'),
      platformLocked: Boolean(values.platform_locked ?? false),
      areaLocks: (values.area_locks as Record<string, boolean>) || {},
      features: {
        webDataEntry:
          Boolean(webEntrySetting) || webEntryRoles.includes('super_admin'),
        export: true,
        import: true,
      },
      pausedForms: [],
    };
  }

  private asString(val: unknown, fallback: string): string {
    return typeof val === 'string' ||
      typeof val === 'number' ||
      typeof val === 'boolean'
      ? String(val)
      : fallback;
  }

  /**
   * Returns current consent version string setting.
   */
  async getConsentVersion(): Promise<string> {
    const val = await this.getSetting<unknown>('consent_version', 'consent.v1');
    return this.asString(val, 'consent.v1');
  }

  /**
   * Helper to fetch setting from app_settings with fallback.
   */
  async getSetting<T = unknown>(key: string, defaultValue: T): Promise<T> {
    try {
      const setting = await this.prisma.appSetting.findUnique({
        where: { key },
      });
      return setting ? (setting.value as T) : defaultValue;
    } catch {
      return defaultValue;
    }
  }

  /**
   * Updates an app setting (Super Admin only).
   */
  async updateSetting(
    key: string,
    value: Prisma.InputJsonValue,
  ): Promise<void> {
    await this.prisma.appSetting.upsert({
      where: { key },
      update: { value },
      create: { key, value },
    });
    await this.cache.invalidateTags([CacheTags.config]);
  }

  /** Read straight from the table, so a switch-off applies on every instance and a read error refuses the request. */
  async isFeatureEnabled(feature: 'export' | 'import'): Promise<boolean> {
    const row = await this.prisma.appSetting.findUnique({ where: { key: `flag:${feature}` } });
    return row?.value !== false;
  }

  /** Writes the flag and its audit event together. One row per flag, so two changes cannot overwrite each other. */
  async setFeatureFlag(actorId: string, key: string, enabled: boolean, reason: string): Promise<void> {
    await this.prisma.$transaction([
      this.prisma.appSetting.upsert({ where: { key }, update: { value: enabled }, create: { key, value: enabled } }),
      this.prisma.securityEvent.create({
        data: { profileId: actorId, eventType: 'feature_flag_changed', meta: { key, enabled, reason } },
      }),
    ]);
    await this.cache.invalidateTags([CacheTags.config]);
  }

  async formExists(id: string): Promise<boolean> {
    return Boolean(await this.prisma.formVersion.findUnique({ where: { id }, select: { id: true } }));
  }

  /** Whether a district, DS or GN division with this ID exists. */
  async areaExists(type: 'gn' | 'ds' | 'district', id: string): Promise<boolean> {
    if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) return false;
    const args = { where: { id }, select: { id: true } };
    const row =
      type === 'gn'
        ? await this.prisma.gnDivision.findUnique(args)
        : type === 'ds'
          ? await this.prisma.divisionalSecretariat.findUnique(args)
          : await this.prisma.district.findUnique(args);
    return Boolean(row);
  }

  /**
   * Checks platform lock status for a given user scope.
   * super_admin is never locked.
   */
  async getPlatformLockStatus(scope: {
    gnId?: string;
    dsId?: string;
    districtId?: string;
    role?: string;
  }): Promise<{ locked: boolean; reason?: string }> {
    if (scope.role === 'super_admin') return { locked: false };

    const config = await this.getConfig();
    if (config.platformLocked) return { locked: true, reason: 'platform' };

    const areaLocks = config.areaLocks || {};
    if (scope.districtId && areaLocks[`district_lock:${scope.districtId}`]) {
      return { locked: true, reason: 'district' };
    }

    if (scope.dsId && areaLocks[`ds_lock:${scope.dsId}`]) {
      return { locked: true, reason: 'ds' };
    }

    if (scope.gnId && areaLocks[`gn_lock:${scope.gnId}`]) {
      return { locked: true, reason: 'gn' };
    }

    return { locked: false };
  }

  /**
   * Returns all area lock settings (gn_lock:*, ds_lock:*, district_lock:*).
   */
  async getAreaLocks(): Promise<{ key: string; locked: boolean }[]> {
    try {
      const rows = await this.prisma.appSetting.findMany({
        where: {
          OR: [
            { key: { startsWith: 'gn_lock:' } },
            { key: { startsWith: 'ds_lock:' } },
            { key: { startsWith: 'district_lock:' } },
          ],
        },
      });
      return rows.map((r) => ({ key: r.key, locked: Boolean(r.value) }));
    } catch {
      return [];
    }
  }

  /**
   * Compares two semantic version strings (e.g. "1.2.3").
   * Returns:
   * -1 if v1 < v2
   *  0 if v1 === v2
   *  1 if v1 > v2
   */
  compareSemver(v1: string, v2: string): number {
    const p1 = v1.split('.').map((n) => parseInt(n, 10) || 0);
    const p2 = v2.split('.').map((n) => parseInt(n, 10) || 0);

    for (let i = 0; i < Math.max(p1.length, p2.length); i++) {
      const num1 = p1[i] ?? 0;
      const num2 = p2[i] ?? 0;
      if (num1 > num2) return 1;
      if (num1 < num2) return -1;
    }
    return 0;
  }
}
