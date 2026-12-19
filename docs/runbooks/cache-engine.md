# Cache engine

Code: `apps/api/src/common/cache/`. Admin/ops: `GET /v1/admin/cache`, `POST /v1/admin/cache/invalidate` (super_admin; excluded from the OpenAPI contract). Metrics: `grs_cache_*` on `/metrics`.

## Why it exists
Before this, each authenticated request cost at least two database round trips before the handler ran (rate-limit upsert + account lookup), on serverless with a 1-connection pooler. Reference data (lookups, areas, config) and dashboard statistics were re-read on every call.

## Design
| Piece | What it does |
|---|---|
| L1 | In-process bounded LRU (entries + bytes). Values stored serialized, so callers can't mutate shared objects. |
| L2 (optional) | Redis over REST (Upstash / Vercel KV). No TCP connections to exhaust on serverless. Behind a circuit breaker; any failure degrades to L1/the database, never to an error. |
| Single-flight | Concurrent misses for a key run the loader once per instance. |
| SWR / stale-if-error | Within `staleMs` after expiry a value is served while a refresh runs (via `waitUntil` on Vercel). |
| Tag invalidation | Entries snapshot tag versions *before* the loader runs; a tag bump makes them unservable. Versions live in L2, so every instance converges within `CACHE_TAG_SYNC_MS` (1 s). |
| Data-layer hooks | A Prisma extension turns writes into invalidations (`cache-invalidation.ts`): profile security fields, areas, lookups, app settings. New code paths that write these models are covered automatically. |
| Shared rate-limit counters | Atomic windowed counter in L2; falls back to the database counter if L2 is absent/down. |

## What is cached (`cache.policies.ts`)
| Namespace | Fresh / stale | Invalidated by |
|---|---|---|
| `auth.principal` | 5 s / 0, **only with L2** | Profile writes touching role, scope ids, `isActive`, `tokenVersion` |
| `config` | 10 s / 0 | `app_settings` writes |
| `lookups` | 5 min / 60 min | `lookup_values` writes |
| `areas` | 5 min / 30 min | district / DS / GN / team writes (not `statsDirtyAt`) |
| `stats.progress` | 30 s / 60 s | area writes, stats rollup finishing |

**Never cache personal data** (names, NIC, phones, household/client records) in either tier.

## Security properties of the auth cache
- Off by default without a shared store (revocation on other instances would lag by the TTL). Set `AUTH_PRINCIPAL_CACHE_TTL_MS` to opt in anyway.
- Only **active** accounts are cached; deactivated/missing accounts are always re-read.
- A token whose `tokenVersion` differs from the cached one triggers a re-read before any rejection.
- `strict` namespace: if L2 is configured but its circuit is open, the cache is bypassed.
- Residual window: a revocation made by raw SQL / pg_cron / the SQL editor does not pass through the ORM and is bounded by the 5 s TTL. A write inside a transaction is announced before commit, so tags are bumped again 1.5 s later.
- Authorization is never cached: services check permissions first and cache only the data load, keyed by every input that changes it (stats key includes area + caller scope dimension, or user id when RLS is on).

## Operating it
- Provision Upstash in the API region; set `UPSTASH_REDIS_REST_URL` / `_TOKEN` (or the `_FILE` variant). Without them the API runs on L1 only.
- Kill switch: `CACHE_ENABLED=false` (redeploy). One namespace: `CACHE_TTL_<NS>_MS=0`.
- Bad cached payload after a deploy that changes a shape: bump `CACHE_SCHEMA_VERSION`.
- Flush: `POST /v1/admin/cache/invalidate {"namespace":"stats.progress"}` or `{"all":true}`.
- Watch: `grs_cache_requests_total{result}` hit ratio, `grs_cache_l2_circuit_open`, `grs_cache_errors_total`, `grs_cache_load_duration_seconds`.

## Adding a cache
1. Add the namespace + tags + default TTLs in `cache.policies.ts`.
2. Do the permission check first; then `cache.getOrLoad(ns, [every input that changes the result], loader)`.
3. Cache only JSON-safe DTOs (a hit returns the JSON round-trip: Dates become strings).
4. Map the writes that make it stale in `tagsForWrite`, and add a test.
5. Don't cache a degraded/fallback result: use `shouldCache`.

## Not covered (deliberately)
`releases` keeps its own cache; household/client reads; a TCP Redis adapter (implement `SharedCacheStore`); cross-instance stampede locks (single-flight is per instance).
