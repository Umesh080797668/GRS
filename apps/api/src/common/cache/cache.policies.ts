import { CachePolicy } from './cache.types';

/**
 * Every cached namespace is declared here, once, with its freshness and invalidation rules.
 * Call sites only name the namespace; ops can tune TTLs with CACHE_TTL_<NAMESPACE>_MS
 * (namespace upper-cased, non-alphanumerics -> "_"), e.g. CACHE_TTL_STATS_PROGRESS_MS=15000,
 * and switch a single namespace off with a value of 0.
 *
 * WHAT MAY BE CACHED
 *   Reference data (areas, lookups, config), pre-aggregated statistics, and the authenticated
 *   principal (role + scope ids). NEVER cache personal data (names, NIC, phone numbers,
 *   household or client records) in either tier.
 */
export const CacheNamespaces = {
  authPrincipal: 'auth.principal',
  config: 'config',
  lookups: 'lookups',
  areas: 'areas',
  statsProgress: 'stats.progress',
} as const;

export type CacheNamespace =
  (typeof CacheNamespaces)[keyof typeof CacheNamespaces];

export const CacheTags = {
  config: 'config',
  lookups: 'lookups',
  areas: 'areas',
  stats: 'stats',
  /** Any change to one profile's security-relevant fields (role, scope ids, isActive, tokenVersion). */
  profile: (id: string) => `profile:${id}`,
  /** Bulk profile change where the affected ids are unknown (updateMany / deleteMany). */
  allProfiles: 'profile:*',
} as const;

const s = (n: number) => n * 1000;
const m = (n: number) => n * 60_000;

/**
 * Built-in policies. `hasSharedStore` lets a namespace choose a stricter default when only
 * per-process caching is available.
 */
export function builtinPolicy(
  ns: string,
  hasSharedStore: boolean,
): CachePolicy {
  switch (ns) {
    case CacheNamespaces.authPrincipal:
      return {
        // Every authenticated request re-checks the account (deactivation / token_version).
        // Caching that check is a deliberate trade-off, so it is only on by default when a
        // shared store exists: tag versions then propagate a revocation to every instance
        // within `tagSyncMs` (1 s). Without one it is OFF unless AUTH_PRINCIPAL_CACHE_TTL_MS is set,
        // because revocation on other instances would otherwise lag by the full TTL.
        ttlMs: hasSharedStore ? s(5) : 0,
        l1: true,
        l2: false,
        strict: true,
        jitter: 0,
      };
    case CacheNamespaces.config:
      // Platform-lock and version-gate flags must take effect quickly: no stale window.
      return { ttlMs: s(10), staleMs: 0, tags: [CacheTags.config] };
    case CacheNamespaces.lookups:
      return { ttlMs: m(5), staleMs: m(60), tags: [CacheTags.lookups] };
    case CacheNamespaces.areas:
      return { ttlMs: m(5), staleMs: m(30), tags: [CacheTags.areas] };
    case CacheNamespaces.statsProgress:
      // pg_cron rolls stats up every 5 minutes, so 30 s of extra staleness is invisible.
      return {
        ttlMs: s(30),
        staleMs: s(60),
        tags: [CacheTags.stats, CacheTags.areas],
      };
    default:
      return { ttlMs: s(30), staleMs: 0 };
  }
}

export function envTtlOverride(
  ns: string,
  env: NodeJS.ProcessEnv = process.env,
): number | undefined {
  const key = `CACHE_TTL_${ns.toUpperCase().replace(/[^A-Z0-9]+/g, '_')}_MS`;
  const raw =
    env[key] ??
    (ns === CacheNamespaces.authPrincipal
      ? env.AUTH_PRINCIPAL_CACHE_TTL_MS
      : undefined);
  if (raw === undefined || raw === '') return undefined;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : undefined;
}
