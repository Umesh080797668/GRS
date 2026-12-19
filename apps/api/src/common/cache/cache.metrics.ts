/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-argument -- network JSON / registry lookups are untyped */
import * as client from 'prom-client';
import { registry } from '../observability/metrics';

/** Cache instruments on the shared registry, scraped with the rest at GET /metrics. */

function existing<T>(name: string): T | undefined {
  return registry.getSingleMetric(name) as T | undefined;
}

export const cacheRequests =
  existing<client.Counter<'namespace' | 'result'>>(
    'grs_cache_requests_total',
  ) ??
  new client.Counter({
    name: 'grs_cache_requests_total',
    help: 'Cache lookups by namespace and result (hit_l1, hit_l2, miss, stale, stale_error, bypass, negative)',
    labelNames: ['namespace', 'result'] as const,
    registers: [registry],
  });

export const cacheLoadSeconds =
  existing<client.Histogram<'namespace'>>('grs_cache_load_duration_seconds') ??
  new client.Histogram({
    name: 'grs_cache_load_duration_seconds',
    help: 'Time spent in cache loaders (the work the cache saved on a hit)',
    labelNames: ['namespace'] as const,
    buckets: [0.005, 0.025, 0.1, 0.25, 0.5, 1, 2.5, 5, 10],
    registers: [registry],
  });

export const cacheErrors =
  existing<client.Counter<'tier' | 'op'>>('grs_cache_errors_total') ??
  new client.Counter({
    name: 'grs_cache_errors_total',
    help: 'Cache backend errors by tier and operation',
    labelNames: ['tier', 'op'] as const,
    registers: [registry],
  });

export const cacheInvalidations =
  existing<client.Counter<'kind'>>('grs_cache_invalidations_total') ??
  new client.Counter({
    name: 'grs_cache_invalidations_total',
    help: 'Cache invalidations by kind (tag, key, all)',
    labelNames: ['kind'] as const,
    registers: [registry],
  });

export const cacheL1Entries =
  existing<client.Gauge<string>>('grs_cache_l1_entries') ??
  new client.Gauge({
    name: 'grs_cache_l1_entries',
    help: 'Entries currently in the in-process cache tier',
    registers: [registry],
  });

export const cacheL2Circuit =
  existing<client.Gauge<string>>('grs_cache_l2_circuit_open') ??
  new client.Gauge({
    name: 'grs_cache_l2_circuit_open',
    help: '1 while the shared-store circuit breaker is open (cache degraded to L1)',
    registers: [registry],
  });
