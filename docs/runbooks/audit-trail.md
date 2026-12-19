# Runbook: super-admin audit trail ("every user action")

Dashboard: **Audit Trail** (`/audit`, super admin only). API: `GET /v1/admin/audit/actions | actors | actors/:id/summary`.

## What it shows
One chronological feed over every place the system records user activity:

| Type | Source table | What a row means |
|---|---|---|
| Changes | `user_action_log` (new, migration 23) | an authenticated POST/PUT/PATCH/DELETE: route template, record id, status, outcome, IP, duration. **Includes refused (403) and failed attempts.** |
| Record views | `access_log` | a read of personal records / an export (filters redacted, result counts) |
| Account actions | `account_audit` | created, password reset, deactivated, ... |
| Client edits | `client_audit` | a client record changed: the **names** of the changed fields and the reason, never the values |
| Security | `security_events` | failed logins, lockouts, new devices, MFA, session revocations, rate limiting |
| Sign-ins | `user_sessions` | a session started on web/mobile |

Filters: user (typeahead), event types, date range (max 92 days, default last 7), outcome, text, one record id. Keyset
pagination, CSV export of the loaded rows (formula-injection safe). Selecting a user shows a 30-day summary.

## Privacy and integrity
- No request bodies, query values, before/after values or response data are stored or shown. Entity ids come only from
  UUID URL parameters.
- Reading the trail is recorded too: every `/v1/admin/audit/*` call writes a `user_action_log` row.
- `user_action_log` rows are hash-chained into `audit_ledger` like the other audit tables (verify with
  `SELECT grs_verify_audit_ledger();`, see `audit-ledger.md`).
- Retention: `SELECT grs_run_action_log_retention();` deletes rows older than 400 days (ledger rows stay). Schedule it
  with pg_cron next to `grs_run_retention()`.

## Limits to know
- "Every action" means every authenticated API write plus the existing audit tables. Direct database edits (SQL editor,
  pg_cron) and unauthenticated requests (login attempts appear under Security) are not API actions.
- GET requests are not logged by default (volume); `ACTION_LOG_READS=true` adds them. Personal-data reads are already in
  `access_log`.
- One insert per mutating request, awaited before the response (serverless). `ACTION_LOG_ENABLED=false` switches it off.

## Rollout
1. Apply `prisma/migrations/23_user_action_log.sql` (after migration 18; idempotent).
2. Deploy API, then dashboard. No data backfill: the Changes feed starts at deploy time; older history comes from the other tables.
