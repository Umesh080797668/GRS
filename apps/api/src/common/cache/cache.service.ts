import { isTraining } from '../env/app-env';
import {
  Inject,
  Injectable,
  Logger,
  OnModuleInit,
  Optional,
} from '@nestjs/common';
import { createHash, randomBytes } from 'crypto';
import { waitUntil } from '@vercel/functions';
import { CACHE_OPTIONS } from './cache.types';
import type {
  CacheKeyPart,
  CachePolicy,
  CacheServiceOptions,
  CacheStatsSnapshot,
  LoadOptions,
  SharedCacheStore,
} from './cache.types';
import { MemoryStore } from './memory.store';
import { CircuitBreaker } from './circuit-breaker';
import { builtinPolicy, envTtlOverride } from './cache.policies';
import { createSharedStoreFromEnv } from './upstash.store';
import {
  cacheErrors,
  cacheInvalidations,
  cacheL1Entries,
  cacheL2Circuit,
  cacheLoadSeconds,
  cacheRequests,
} from './cache.metrics';

/** What is stored (serialized) in both tiers. */
interface Envelope {
  /** value */
  d: unknown;
  /** created at (ms) */
  c: number;
  /** fresh until (ms) */
  f: number;
  /** hard expiry (ms): never served after this */
  x: number;
  /** tag -> version snapshot taken BEFORE the loader ran */
  g?: Record<string, string>;
  /** negative entry (null/undefined result) */
  n?: 1;
  /** the original value was `undefined` */
  u?: 1;
}

interface Counters {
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
}

type L2Result<T> = { ok: true; value: T } | { ok: false };

const MAX_TAG_ENTRIES = 20_000;
const TAG_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const DEFAULT_TAG_VERSION = '0';

/**
 * Two-tier cache with the properties a production API needs:
 *
 *  - L1 (memory) + optional L2 (shared Redis over REST), fail-soft: any L2 problem degrades to L1
 *    / the loader behind a circuit breaker, it never fails a request.
 *  - Single-flight: concurrent misses for one key run the loader once per process.
 *  - Stale-while-revalidate and stale-if-error inside a bounded window.
 *  - Tag invalidation that works across instances (versioned tags in L2, trusted for `tagSyncMs`).
 *    The tag versions are read BEFORE the loader runs, so an invalidation that lands mid-load
 *    makes the freshly loaded entry stale at birth instead of being silently overwritten.
 *  - TTL jitter, per-value size cap, negative caching, kill switch (CACHE_ENABLED=false).
 *  - Prometheus metrics and an admin snapshot.
 *
 * Authorization is NOT the cache's job: callers must perform permission checks first and only
 * cache the data load, with every input that changes the result in the key.
 */
@Injectable()
export class CacheService implements OnModuleInit {
  private readonly logger = new Logger(CacheService.name);
  private readonly enabled: boolean;
  private readonly keyPrefix: string;
  private readonly schemaVersion: string;
  private readonly tagSyncMs: number;
  private readonly maxValueBytes: number;
  private readonly policyOverrides: Record<string, Partial<CachePolicy>>;
  private readonly now: () => number;
  private readonly l1: MemoryStore;
  private readonly l2: SharedCacheStore | null;
  private readonly breaker: CircuitBreaker;
  private readonly inflight = new Map<
    string,
    { promise: Promise<unknown>; generation: number }
  >();
  /** Bumped by every invalidation, so later reads do not join a load that began before it. */
  private generation = 0;
  private readonly tags = new Map<string, { v: string; at: number }>();
  private readonly counters = new Map<string, Counters>();
  private tagInvalidations = 0;
  private keyInvalidations = 0;

  constructor(
    @Optional() @Inject(CACHE_OPTIONS) options: CacheServiceOptions = {},
  ) {
    const env = process.env;
    this.now = options.now ?? Date.now;
    this.enabled = options.enabled ?? env.CACHE_ENABLED !== 'false';
    this.keyPrefix = options.keyPrefix ?? (env.CACHE_KEY_PREFIX || 'grs');
    this.schemaVersion =
      options.schemaVersion ?? (env.CACHE_SCHEMA_VERSION || '1');
    this.tagSyncMs =
      options.tagSyncMs ??
      (env.CACHE_TAG_SYNC_MS ? Number(env.CACHE_TAG_SYNC_MS) : 1000);
    this.maxValueBytes =
      options.maxValueBytes ??
      (Number(env.CACHE_MAX_VALUE_BYTES) || 512 * 1024);
    this.policyOverrides = options.policies ?? {};
    this.l1 = new MemoryStore(
      options.l1MaxEntries ?? (Number(env.CACHE_L1_MAX_ENTRIES) || 5000),
      options.l1MaxBytes ?? (Number(env.CACHE_L1_MAX_MB) || 32) * 1024 * 1024,
      this.now,
    );
    this.l2 =
      options.l2 !== undefined
        ? options.l2
        : this.enabled
          ? this.safeCreateStore()
          : null;
    this.breaker = new CircuitBreaker(5, 15_000, this.now);
  }

  /** Runs only for the instance Nest manages, not for the throwaway fallbacks services create. */
  onModuleInit(): void {
    if (this.enabled) {
      this.logger.log(
        `Cache enabled (L1 ${this.l1.maxEntries} entries, L2 ${this.l2 ? this.l2.name : 'none'})`,
      );
    } else {
      this.logger.warn(
        'Cache disabled (CACHE_ENABLED=false): every read goes to the source of truth',
      );
    }
  }

  /** A cache that never stores anything: loaders always run. For optional-DI fallbacks and unit tests. */
  static disabled(): CacheService {
    return new CacheService({ enabled: false, l2: null });
  }

  /** Per-process cache only (no shared store), regardless of environment. */
  static local(options: CacheServiceOptions = {}): CacheService {
    return new CacheService({
      ...options,
      l2: null,
      enabled: options.enabled ?? true,
    });
  }

  // ───────────────────────────── public API ─────────────────────────────

  isEnabled(): boolean {
    return this.enabled;
  }

  hasSharedStore(): boolean {
    return this.enabled && this.l2 !== null;
  }

  /**
   * Read-through. Returns the cached value, or runs `loader`, stores the result and returns it.
   * `keyParts` must contain EVERY input that changes the result (area id, role scope, filters...).
   * Cached values must be JSON-safe: a hit returns the JSON round-trip of the stored value
   * (Dates become ISO strings), so cache DTOs that are about to be serialized anyway.
   */
  async getOrLoad<T>(
    namespace: string,
    keyParts: CacheKeyPart[],
    loader: () => Promise<T>,
    options: LoadOptions<T> = {},
  ): Promise<T> {
    const c = this.counter(namespace);
    const policy = this.resolvePolicy(namespace, options);

    // Cache keys do not carry the mode, so training reads the database every time and leaves no entries.
    if (!this.enabled || policy.ttlMs <= 0 || isTraining()) {
      this.count(namespace, c, 'bypass');
      return loader();
    }
    // Security-sensitive namespaces must not run on a cache that may have missed invalidations.
    if (policy.strict && this.l2 && this.breaker.state === 'open') {
      this.count(namespace, c, 'bypass');
      return loader();
    }

    const key = this.buildKey(namespace, keyParts);

    if (!options.refresh) {
      const found = await this.lookup(namespace, key, policy);
      if (found === 'bypass') {
        this.count(namespace, c, 'bypass');
        return loader();
      }
      if (found) {
        const value = this.decode<T>(found.env);
        if (found.env.n) this.count(namespace, c, 'negative');
        if (found.fresh) {
          this.count(namespace, c, found.tier === 'l1' ? 'hitsL1' : 'hitsL2');
          return value;
        }
        // Stale but inside the SWR window: answer now, refresh behind the response.
        this.count(namespace, c, 'stale');
        this.refreshInBackground(namespace, key, policy, loader, options, c);
        return value;
      }
    }

    this.count(namespace, c, 'misses');
    return this.load(namespace, key, policy, loader, options, c);
  }

  /**
   * Invalidates every entry carrying any of `tags`, in this process immediately and in every other
   * instance within `tagSyncMs` (when a shared store is configured). Resolves to true when the
   * invalidation reached the shared store (or there is none to reach).
   */
  async invalidateTags(tags: string[]): Promise<boolean> {
    const unique = [...new Set(tags.filter(Boolean))];
    if (unique.length === 0 || !this.enabled) return true;
    const version = `${this.now().toString(36)}${randomBytes(4).toString('hex')}`;
    const t = this.now();
    this.generation++;
    for (const tag of unique) this.tags.set(tag, { v: version, at: t });
    this.tagInvalidations += unique.length;
    cacheInvalidations.inc({ kind: 'tag' }, unique.length);

    if (!this.l2) return true;
    const results = await Promise.all(
      unique.map((tag) =>
        this.l2Try('tag', () =>
          this.l2!.set(this.tagKey(tag), version, TAG_TTL_MS),
        ),
      ),
    );
    const ok = results.every((r) => r.ok);
    if (!ok) {
      this.logger.warn(
        `Cache invalidation for [${unique.join(', ')}] reached this instance only; others converge at TTL expiry`,
      );
    }
    return ok;
  }

  /** Invalidates every entry of one namespace (all instances). */
  invalidateNamespace(namespace: string): Promise<boolean> {
    return this.invalidateTags([this.nsTag(namespace)]);
  }

  /** Invalidates everything this engine has cached (all instances). Use sparingly. */
  async invalidateAll(): Promise<boolean> {
    cacheInvalidations.inc({ kind: 'all' });
    this.l1.clear();
    return this.invalidateTags([this.allTag()]);
  }

  /**
   * Deletes one key from this process and the shared store. Other instances' L1 copies live until
   * their TTL; prefer tags when an entry must disappear everywhere promptly.
   */
  async invalidateKey(
    namespace: string,
    keyParts: CacheKeyPart[],
  ): Promise<void> {
    if (!this.enabled) return;
    const key = this.buildKey(namespace, keyParts);
    this.l1.delete(key);
    this.generation++;
    this.keyInvalidations++;
    cacheInvalidations.inc({ kind: 'key' });
    if (this.l2) await this.l2Try('del', () => this.l2!.del([key]));
  }

  /**
   * Shared fixed-window counter for rate limiting. Returns null when no shared store is configured
   * or it is unavailable, so the caller can fall back to its own source of truth.
   */
  async incrWindow(
    key: string,
    windowMs: number,
  ): Promise<{ count: number; ttlMs: number } | null> {
    if (!this.enabled || !this.l2) return null;
    const r = await this.l2Try('incr', () =>
      this.l2!.incrWindow(`${this.keyPrefix}:rl:${key}`, windowMs),
    );
    return r.ok ? r.value : null;
  }

  /** Drops this process's L1 only (shared tier and tag versions untouched). */
  flushLocal(): void {
    this.l1.clear();
  }

  stats(): CacheStatsSnapshot {
    const namespaces: CacheStatsSnapshot['namespaces'] = {};
    for (const [ns, c] of this.counters) {
      const served = c.hitsL1 + c.hitsL2 + c.stale;
      const total = served + c.misses;
      namespaces[ns] = {
        ...c,
        hitRatio: total === 0 ? 0 : Math.round((served / total) * 1000) / 1000,
      };
    }
    return {
      enabled: this.enabled,
      keyPrefix: this.keyPrefix,
      schemaVersion: this.schemaVersion,
      l1: {
        entries: this.l1.size,
        bytes: this.l1.byteSize,
        maxEntries: this.l1.maxEntries,
        maxBytes: this.l1.maxBytes,
        evictions: this.l1.evictions,
      },
      l2: {
        configured: this.l2 !== null,
        store: this.l2?.name ?? null,
        circuit: this.l2 ? this.breaker.state : 'n/a',
      },
      tagSyncMs: this.tagSyncMs,
      namespaces,
      invalidations: {
        tags: this.tagInvalidations,
        keys: this.keyInvalidations,
      },
    };
  }

  /** Liveness of the shared store for the admin endpoint. */
  async pingShared(): Promise<boolean | null> {
    if (!this.l2) return null;
    return this.l2.ping();
  }

  // ───────────────────────────── internals ─────────────────────────────

  private safeCreateStore(): SharedCacheStore | null {
    try {
      return createSharedStoreFromEnv();
    } catch (err) {
      // A malformed URL must not stop the API from booting; run on L1 and say so loudly.
      this.logger.error(`Shared cache disabled: ${(err as Error).message}`);
      return null;
    }
  }

  private resolvePolicy<T>(ns: string, opts: LoadOptions<T>): CachePolicy {
    const base = builtinPolicy(ns, this.l2 !== null);
    const envTtl = envTtlOverride(ns);
    const merged: CachePolicy = {
      ...base,
      ...(envTtl !== undefined ? { ttlMs: envTtl } : {}),
      ...(this.policyOverrides[ns] ?? {}),
      ...stripUndefined(opts),
    };
    // Implicit tags let a whole namespace / the whole cache be invalidated with one version bump.
    merged.tags = [
      ...new Set([...(merged.tags ?? []), this.nsTag(ns), this.allTag()]),
    ];
    merged.l1 = merged.l1 ?? true;
    merged.l2 = (merged.l2 ?? true) && this.l2 !== null;
    merged.jitter = merged.jitter ?? 0.1;
    merged.staleMs = merged.staleMs ?? 0;
    merged.maxValueBytes = merged.maxValueBytes ?? this.maxValueBytes;
    return merged;
  }

  private nsTag(ns: string): string {
    return `ns:${ns}`;
  }
  private allTag(): string {
    return 'all';
  }
  private tagKey(tag: string): string {
    return `${this.keyPrefix}:c${this.schemaVersion}:tag:${tag}`;
  }

  /** Stable, bounded, injection-safe key. Parts are escaped; very long keys collapse to a hash. */
  buildKey(namespace: string, parts: CacheKeyPart[]): string {
    const head = `${this.keyPrefix}:c${this.schemaVersion}:${namespace}`;
    const body = parts
      .map((p) =>
        p === null || p === undefined
          ? '~'
          : String(p).replace(
            /[^A-Za-z0-9_.\-@=]/g,
            (ch) => `%${ch.charCodeAt(0).toString(16)}`,
          ),
      )
      .join(':');
    const key = `${head}:${body}`;
    if (key.length <= 200) return key;
    return `${head}:h:${createHash('sha256').update(body).digest('hex').slice(0, 40)}`;
  }

  private async lookup(
    ns: string,
    key: string,
    policy: CachePolicy,
  ): Promise<
    { env: Envelope; tier: 'l1' | 'l2'; fresh: boolean } | 'bypass' | null
  > {
    let found: { env: Envelope; tier: 'l1' | 'l2' } | null = null;

    if (policy.l1) {
      const raw = this.l1.get(key);
      const env = raw !== undefined ? this.parse(raw) : null;
      if (env) found = { env, tier: 'l1' };
    }
    if (!found && policy.l2 && this.l2) {
      const r = await this.l2Try('get', () => this.l2!.get(key));
      if (r.ok && r.value) {
        const env = this.parse(r.value);
        if (env && env.x > this.now()) {
          found = { env, tier: 'l2' };
          if (policy.l1) {
            const remaining = env.x - this.now();
            this.l1.set(
              key,
              r.value,
              Math.min(remaining, policy.l1TtlMs ?? remaining),
            );
          }
        }
      }
    }
    if (!found) return null;

    const t = this.now();
    if (found.env.x <= t) {
      this.l1.delete(key);
      return null;
    }

    // Tag check: an entry written before any of its tags was invalidated is never served.
    const tagNames = Object.keys(found.env.g ?? {});
    if (tagNames.length > 0) {
      const current = await this.tagVersions(tagNames, !!policy.strict);
      if (current === null) return 'bypass';
      for (const tag of tagNames) {
        if ((current[tag] ?? DEFAULT_TAG_VERSION) !== found.env.g![tag]) {
          this.l1.delete(key);
          return null;
        }
      }
    }
    return { env: found.env, tier: found.tier, fresh: t < found.env.f };
  }

  /**
   * Current version of each tag. Local bumps are authoritative immediately; remote bumps are
   * picked up when the locally known version is older than `tagSyncMs`. Returns null only for a
   * strict namespace that cannot confirm freshness.
   */
  private async tagVersions(
    tags: string[],
    strict: boolean,
  ): Promise<Record<string, string> | null> {
    const t = this.now();
    const out: Record<string, string> = {};
    const need: string[] = [];
    for (const tag of tags) {
      const c = this.tags.get(tag);
      if (c && (!this.l2 || t - c.at < this.tagSyncMs)) out[tag] = c.v;
      else need.push(tag);
    }
    if (need.length === 0) return out;

    if (!this.l2) {
      for (const tag of need)
        out[tag] = this.rememberTag(tag, DEFAULT_TAG_VERSION, t);
      return out;
    }
    const r = await this.l2Try('tags', () =>
      this.l2!.mget(need.map((tag) => this.tagKey(tag))),
    );
    if (!r.ok) {
      if (strict) return null;
      for (const tag of need)
        out[tag] = this.tags.get(tag)?.v ?? DEFAULT_TAG_VERSION;
      return out;
    }
    need.forEach((tag, i) => {
      out[tag] = this.rememberTag(tag, r.value[i] ?? DEFAULT_TAG_VERSION, t);
    });
    return out;
  }

  private rememberTag(tag: string, v: string, at: number): string {
    this.tags.set(tag, { v, at });
    if (this.tags.size > MAX_TAG_ENTRIES) {
      // Only default-version entries may be forgotten: they equal what a missing entry resolves to.
      for (const [k, e] of this.tags) {
        if (e.v === DEFAULT_TAG_VERSION) this.tags.delete(k);
        if (this.tags.size <= MAX_TAG_ENTRIES * 0.8) break;
      }
    }
    return v;
  }

  private load<T>(
    ns: string,
    key: string,
    policy: CachePolicy,
    loader: () => Promise<T>,
    options: LoadOptions<T>,
    c: Counters,
  ): Promise<T> {
    const generation = this.generation;
    const running = this.inflight.get(key);
    if (running && running.generation === generation) {
      c.coalesced++;
      return running.promise as Promise<T>;
    }
    const p = (async () => {
      // Snapshot BEFORE loading (see class comment).
      const snapshot = await this.tagVersions(policy.tags ?? [], false);
      const t0 = process.hrtime.bigint();
      c.loads++;
      let value: T;
      try {
        value = await loader();
      } catch (err) {
        c.loadErrors++;
        throw err;
      } finally {
        cacheLoadSeconds.observe(
          { namespace: ns },
          Number(process.hrtime.bigint() - t0) / 1e9,
        );
      }
      this.store(key, value, policy, snapshot ?? {}, options.shouldCache);
      return value;
    })().finally(() => {
      // A newer load may have replaced this one.
      if (this.inflight.get(key)?.promise === p) this.inflight.delete(key);
    });
    this.inflight.set(key, { promise: p, generation });
    return p;
  }

  private refreshInBackground<T>(
    ns: string,
    key: string,
    policy: CachePolicy,
    loader: () => Promise<T>,
    options: LoadOptions<T>,
    c: Counters,
  ): void {
    if (this.inflight.get(key)?.generation === this.generation) return;
    const p = this.load(ns, key, policy, loader, options, c).catch((err) => {
      // The stale value stays in place until its hard expiry.
      c.staleOnError++;
      cacheRequests.inc({ namespace: ns, result: 'stale_error' });
      this.logger.warn(
        `Background refresh of ${ns} failed, serving stale: ${(err as Error)?.message}`,
      );
    });
    this.defer(p);
  }

  /** Synchronous L1 write; the L2 write is deferred so a miss does not wait for the network. */
  private store(
    key: string,
    value: unknown,
    policy: CachePolicy,
    snapshot: Record<string, string>,
    shouldCache?: (v: unknown) => boolean,
  ): void {
    const negative = value === null || value === undefined;
    if (negative && !((policy.negativeTtlMs ?? 0) > 0)) return;
    if (shouldCache && !shouldCache(value)) return;

    const base = negative ? (policy.negativeTtlMs as number) : policy.ttlMs;
    const stale = negative ? 0 : (policy.staleMs ?? 0);
    const jitter = policy.jitter ?? 0;
    const fresh = Math.max(
      1,
      Math.round(base * (1 + (Math.random() * 2 - 1) * jitter)),
    );
    const t = this.now();
    const env: Envelope = {
      d: negative ? null : value,
      c: t,
      f: t + fresh,
      x: t + fresh + stale,
      g: snapshot,
    };
    if (negative) env.n = 1;
    if (value === undefined) env.u = 1;

    let raw: string;
    try {
      raw = JSON.stringify(env);
    } catch {
      return; // not JSON-safe (BigInt, cycles): serve uncached rather than fail
    }
    if (raw.length > (policy.maxValueBytes as number)) return;

    const hard = fresh + stale;
    if (policy.l1) {
      this.l1.set(key, raw, Math.min(hard, policy.l1TtlMs ?? hard));
      cacheL1Entries.set(this.l1.size);
    }
    if (policy.l2 && this.l2) {
      this.defer(this.l2Try('set', () => this.l2!.set(key, raw, hard)));
    }
  }

  private parse(raw: string): Envelope | null {
    try {
      const env = JSON.parse(raw) as Envelope;
      return env &&
        typeof env === 'object' &&
        typeof env.f === 'number' &&
        typeof env.x === 'number'
        ? env
        : null;
    } catch {
      return null;
    }
  }

  private decode<T>(env: Envelope): T {
    return (env.u ? undefined : env.d) as T;
  }

  /** The only door to L2: breaker, error accounting, never throws. */
  private async l2Try<T>(
    op: string,
    fn: () => Promise<T>,
  ): Promise<L2Result<T>> {
    if (!this.l2 || !this.breaker.allow()) {
      cacheL2Circuit.set(this.breaker.state === 'open' ? 1 : 0);
      return { ok: false };
    }
    try {
      const value = await fn();
      this.breaker.success();
      cacheL2Circuit.set(0);
      return { ok: true, value };
    } catch (err) {
      this.breaker.failure();
      cacheErrors.inc({ tier: 'l2', op });
      cacheL2Circuit.set(this.breaker.state === 'open' ? 1 : 0);
      this.logger.debug?.(`L2 ${op} failed: ${(err as Error)?.message}`);
      return { ok: false };
    }
  }

  /** Keeps background work alive after the HTTP response on serverless runtimes. */
  private defer(p: Promise<unknown>): void {
    p.catch(() => undefined);
    try {
      waitUntil(p);
    } catch {
      /* not on Vercel: the promise simply runs to completion */
    }
  }

  private counter(ns: string): Counters {
    let c = this.counters.get(ns);
    if (!c) {
      c = {
        hitsL1: 0,
        hitsL2: 0,
        misses: 0,
        stale: 0,
        staleOnError: 0,
        bypass: 0,
        negative: 0,
        loads: 0,
        loadErrors: 0,
        coalesced: 0,
      };
      this.counters.set(ns, c);
    }
    return c;
  }

  private count(
    ns: string,
    c: Counters,
    what: 'hitsL1' | 'hitsL2' | 'misses' | 'stale' | 'bypass' | 'negative',
  ): void {
    c[what]++;
    const label = {
      hitsL1: 'hit_l1',
      hitsL2: 'hit_l2',
      misses: 'miss',
      stale: 'stale',
      bypass: 'bypass',
      negative: 'negative',
    }[what];
    cacheRequests.inc({ namespace: ns, result: label });
  }
}

function stripUndefined<T extends object>(o: T): Partial<T> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(o)) {
    if (v !== undefined && k !== 'shouldCache' && k !== 'refresh') out[k] = v;
  }
  return out as Partial<T>;
}
