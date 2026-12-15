# Runbook: database safety and zero-downtime migrations

## Connection pooling

`DATABASE_URL` points at the transaction pooler (PgBouncer/Supavisor: `...:6543/...?pgbouncer=true&connection_limit=1`),
`DIRECT_URL` (port 5432) is used only for migrations. Keep that split.

## Timeouts

Run `scripts/sql/db-safety.sql` once per environment (replace `grs_app` with the API's database user). It sets, per role:
`statement_timeout = 30s`, `idle_in_transaction_session_timeout = 60s`, `lock_timeout = 10s`.
They are role-level because session `SET` is unreliable behind a transaction pooler. Give the export worker its own role
with a longer `statement_timeout`.

## Indexes

Migration 19 adds keyset indexes `(gn_id | team_id, updated_at, id)` on `households` and `clients`, which match the
mobile sync pull ordering, plus the blind-index index. They use `CREATE INDEX CONCURRENTLY` (no write lock, so the file
must run **outside** a transaction).
Review quarterly: `SELECT relname, idx_scan FROM pg_stat_user_indexes ORDER BY idx_scan;` (unused indexes cost writes) and
`EXPLAIN (ANALYZE, BUFFERS)` the sync and stats queries on a production-sized copy.

## Expand, then contract

The previous app version keeps serving traffic during a deploy, so a migration must work for **both** versions.

| Step | Release | Example (rename a column) |
|---|---|---|
| Expand | N | add the new column (nullable), dual-write, backfill in batches |
| Migrate readers | N+1 | read the new column; stop writing the old one |
| Contract | N+2 (after every client is past N) | drop the old column |

Rules enforced by `node scripts/check-migrations.mjs --from 17` (runs in `scripts/ci.sh` and the security workflow):

* no `DROP TABLE/COLUMN`, `RENAME`, `SET NOT NULL`, `ALTER COLUMN ... TYPE`, or `TRUNCATE` without a reasoned approval line
  `-- lint-allow: drop-column: <why it is safe>`;
* no blocking `CREATE INDEX` on `clients`/`households` (use `CONCURRENTLY`, in its own non-transactional file).

Also: add columns as nullable (or with a constant default), backfill in batches of ~5,000 rows with pauses, and never mix a
long backfill with DDL in one transaction. Test every migration on an empty database and on a restored backup
(`api-real-db.yml` does the first).

Mobile clients live for months: keep API changes additive (see `docs/api/versioning-and-deprecation.md`).
