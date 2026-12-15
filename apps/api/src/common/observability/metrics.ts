import * as client from 'prom-client';

/** One process-wide registry. Scraped at GET /metrics (bearer METRICS_TOKEN). */
export const registry = new client.Registry();
registry.setDefaultLabels({ service: 'grs-api' });
if (process.env.NODE_ENV !== 'test') {
  client.collectDefaultMetrics({ register: registry });
}

export const httpRequests = new client.Counter({
  name: 'grs_http_requests_total',
  help: 'HTTP requests by method, route and status class',
  labelNames: ['method', 'route', 'status'] as const,
  registers: [registry],
});

export const httpDuration = new client.Histogram({
  name: 'grs_http_request_duration_seconds',
  help: 'HTTP request latency',
  labelNames: ['method', 'route'] as const,
  buckets: [0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10],
  registers: [registry],
});

export const syncOutcomes = new client.Counter({
  name: 'grs_sync_requests_total',
  help: 'Sync endpoint calls by outcome (ok / client_error / server_error)',
  labelNames: ['route', 'outcome'] as const,
  registers: [registry],
});

export const securityEventsTotal = new client.Counter({
  name: 'grs_security_events_total',
  help: 'Security events (failed logins, lockouts, token reuse, MFA failures...)',
  labelNames: ['type'] as const,
  registers: [registry],
});

export const jobsTotal = new client.Counter({
  name: 'grs_jobs_total',
  help: 'Background jobs by name and outcome',
  labelNames: ['job', 'outcome'] as const,
  registers: [registry],
});
