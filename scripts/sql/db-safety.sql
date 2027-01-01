-- =============================================================================
-- Database safety settings (run once per environment as a privileged user).
-- Replace grs_app with the role the API connects as (the user in DATABASE_URL).
--
-- Why role-level and not connection-level: behind PgBouncer / Supavisor in
-- transaction mode, session SET and startup options are not reliable. Role
-- settings are applied by Postgres itself on every new backend.
-- =============================================================================

-- A runaway report or export query is cancelled instead of holding connections.
ALTER ROLE grs_app SET statement_timeout = '30s';

-- Sessions stuck "idle in transaction" (e.g. a crashed serverless instance) are dropped.
ALTER ROLE grs_app SET idle_in_transaction_session_timeout = '60s';

-- Fail fast instead of queueing behind a long migration lock.
ALTER ROLE grs_app SET lock_timeout = '10s';

-- The export worker runs long jobs: give it its own role with a longer limit.
-- CREATE ROLE grs_worker LOGIN PASSWORD '...' IN ROLE grs_app;
-- ALTER ROLE grs_worker SET statement_timeout = '10min';
-- Role settings are not inherited through membership, so repeat the other two:
-- ALTER ROLE grs_worker SET idle_in_transaction_session_timeout = '60s';
-- ALTER ROLE grs_worker SET lock_timeout = '10s';

-- Check:   SELECT rolname, rolconfig FROM pg_roles WHERE rolname LIKE 'grs_%';
