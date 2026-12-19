/**
 * Shared types for the GRS cache engine.
 *
 * Two tiers:
 *   L1  per-process memory (bounded LRU + TTL). Always available, sub-millisecond.
 *   L2  shared store (Redis over HTTPS, e.g. Upstash / Vercel KV). Optional. Shared by every
 *       serverless instance, so it carries cross-instance invalidation and rate-limit counters.
 *
 * The engine never requires L2: without it every instance simply has its own L1 and the
 * documented staleness bound is the entry TTL.
 */

/** Minimal contract a shared (L2) store must satisfy. Implementations must never throw synchronously. */
export interface SharedCacheStore {
  readonly name: string;
  get(key: string): Promise<string | null>;
  mget(keys: string[]): Promise<Array<string | null>>;
  /** `ttlMs` is mandatory: nothing in the shared store may live forever. */
  set(key: string, value: string, ttlMs: number): Promise<void>;
  del(keys: string[]): Promise<void>;
  /**
   * Atomic fixed-window counter. Increments `key`, starting a window of `windowMs` on the first hit.
   * Used by the rate limiter so counting does not need a database write per request.
   */
  incrWindow(
    key: string,
    windowMs: number,
  ): Promise<{ count: number; ttlMs: number }>;
  ping(): Promise<boolean>;
}

export interface CachePolicy {
  /** Fresh lifetime. `<= 0` disables caching for the namespace (loader runs every time). */
  ttlMs: number;
  /**
   * Extra time after `ttlMs` during which the stale value may still be served:
   *  - stale-while-revalidate: returned immediately while a refresh runs in the background;
   *  - stale-if-error: returned when the loader fails.
   * Entries invalidated by a tag are never served, however stale-tolerant the policy.
   */
  staleMs?: number;
  /** TTL for `null`/`undefined` results (negative cache). Unset or 0 means such results are not cached. */
  negativeTtlMs?: number;
  /** Invalidation tags. See CacheService.invalidateTags. */
  tags?: string[];
  /** Use the per-process tier. Default true. */
  l1?: boolean;
  /** Use the shared tier when one is configured. Default true. */
  l2?: boolean;
  /** Cap on how long an entry lives in L1 (defaults to the whole fresh+stale lifetime). */
  l1TtlMs?: number;
  /**
   * Security-sensitive namespace. If a shared store is configured but currently unreachable, the
   * cache is bypassed (the loader always runs) because remote invalidations could be missed.
   */
  strict?: boolean;
  /** Random +/- fraction applied to TTLs so entries written together do not expire together. Default 0.1. */
  jitter?: number;
  /** Values larger than this (serialized) are returned but not cached. */
  maxValueBytes?: number;
}

export interface LoadOptions<T> extends Partial<CachePolicy> {
  /** Return false to skip caching a particular loaded value. */
  shouldCache?: (value: T) => boolean;
  /** Skip the cache read, but still store the freshly loaded value. */
  refresh?: boolean;
}

export type CacheKeyPart = string | number | boolean | null | undefined;

export interface CacheServiceOptions {
  enabled?: boolean;
  keyPrefix?: string;
  schemaVersion?: string;
  l1MaxEntries?: number;
  l1MaxBytes?: number;
  l2?: SharedCacheStore | null;
  /** How long a tag version fetched from L2 is trusted. Bounds cross-instance invalidation lag. */
  tagSyncMs?: number;
  maxValueBytes?: number;
  /** Overrides for namespace policies (tests, tuning). Merged over the built-in defaults. */
  policies?: Record<string, Partial<CachePolicy>>;
  /** Clock injection for tests. */
  now?: () => number;
}

export const CACHE_OPTIONS = Symbol('GRS_CACHE_OPTIONS');

export interface CacheStatsSnapshot {
  enabled: boolean;
  keyPrefix: string;
  schemaVersion: string;
  l1: {
    entries: number;
    bytes: number;
    maxEntries: number;
    maxBytes: number;
    evictions: number;
  };
  l2: {
    configured: boolean;
    store: string | null;
    circuit: 'closed' | 'open' | 'half_open' | 'n/a';
  };
  tagSyncMs: number;
  namespaces: Record<
    string,
    {
      hitsL1: number;
      hitsL2: number;
      misses: number;
      stale: number;
      staleOnError: number;
      bypass: number;
      negative: number;
      loads: number;
      loadErrors: number;
      coalesced: number;
      hitRatio: number;
    }
  >;
  invalidations: { tags: number; keys: number };
}
