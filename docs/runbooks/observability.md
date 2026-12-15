# Runbook: observability

## What you get

* **Request id**: every response carries `X-Request-Id` (a valid incoming id is kept, so app → proxy → API can be correlated). It is stamped on every structured log line (`traceId`) after PII scrubbing.
* **Probes**: `GET /health/live` (process is up, never touches the database) and `GET /health/ready` (database reachable, **503** when not). Use live for restarts, ready for load balancers. `GET /health` is unchanged.
* **Metrics** (`GET /metrics`, Prometheus format, `Authorization: Bearer $METRICS_TOKEN`, 404 until the token is set): `grs_http_requests_total{method,route,status}`, `grs_http_request_duration_seconds`, `grs_sync_requests_total{route,outcome}`, `grs_security_events_total{type}`, `grs_jobs_total{job,outcome}` plus Node runtime metrics. Metrics count requests that reach a route handler; rejections by guards (401/403/429) show up in logs and `grs_security_events_total`, not in the HTTP counters. Route labels are templates (`/v1/clients/:id`), never raw URLs, so there are no ids in labels.
* **Tracing** (optional): set `OTEL_EXPORTER_OTLP_ENDPOINT` and HTTP/Express are traced (10% sampled by default; bodies, headers and query strings are never recorded).
* **Errors**: Sentry is already wired with a scrubber; keep it.

Free backends: Grafana Cloud free tier (metrics + traces + logs), self-hosted Prometheus + Grafana + Tempo/SigNoz, or Grafana Alloy scraping `/metrics`.

Serverless note: on Vercel each instance has its own counters; scrape through a push gateway/Grafana Alloy remote-write, or rely on traces and the request-id logs there. A long-running host (VM/container) scrapes `/metrics` directly.

## Alerts to create

| Alert | Condition |
|---|---|
| High error rate | 5xx share of `grs_http_requests_total` > 2% for 5 min |
| Slow API | p95 of `grs_http_request_duration_seconds` > 1.5 s for 10 min |
| Sync failing | `grs_sync_requests_total{outcome="server_error"}` increasing for 5 min |
| Attack signals | `grs_security_events_total{type="refresh_token_reuse"}` or `account_locked` spikes |
| Jobs dying | `grs_jobs_total{outcome="failed"}` > 0 (dead-lettered export) |
| Not ready | `/health/ready` non-200 for 2 min |

## Dead-lettered exports

```sql
SELECT id, kind, attempts, error, created_at FROM export_jobs WHERE status = 'failed' AND attempts >= max_attempts ORDER BY created_at DESC;
-- retry one after fixing the cause:
UPDATE export_jobs SET status = 'queued', attempts = 0, next_run_at = now(), error = NULL WHERE id = '...';
```
Jobs retry automatically 3 times (30 s, 2 min, 8 min back-off); a job whose worker died is picked up again after 15 minutes; identical
requests from the same user share one active job.
