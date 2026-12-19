-- =============================================================================
-- GRS Database Migration 23: user_action_log
--   One row per authenticated state-changing API request (who, what route, which
--   record id, outcome, from where). Feeds the super-admin audit trail.
--   Stores NO request body, query values or personal data: only the route template,
--   a record id taken from the URL, status and timing.
-- =============================================================================
CREATE TABLE IF NOT EXISTS "user_action_log" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "actor_id" UUID NOT NULL,
    "role" VARCHAR(30) NOT NULL,
    "method" VARCHAR(7) NOT NULL,
    "route" VARCHAR(120) NOT NULL,
    "entity" VARCHAR(40),
    "entity_id" UUID,
    "status" INTEGER NOT NULL,
    "outcome" VARCHAR(10) NOT NULL,
    "duration_ms" INTEGER NOT NULL DEFAULT 0,
    "ip" VARCHAR(45),
    "user_agent" VARCHAR(200),
    "request_id" VARCHAR(64),
    "at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_action_log_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "user_action_log_outcome_chk" CHECK ("outcome" IN ('success', 'failure'))
);

CREATE INDEX IF NOT EXISTS "user_action_log_at_id_idx" ON "user_action_log"("at" DESC, "id" DESC);
CREATE INDEX IF NOT EXISTS "user_action_log_actor_at_idx" ON "user_action_log"("actor_id", "at" DESC);
CREATE INDEX IF NOT EXISTS "user_action_log_entity_idx" ON "user_action_log"("entity_id", "at" DESC);

-- RLS on with no policies: only the API can read or write.
ALTER TABLE "user_action_log" ENABLE ROW LEVEL SECURITY;

-- Tamper-evident: every row also gets a hash-chained audit_ledger entry (see migration 18).
DROP TRIGGER IF EXISTS grs_ledger_user_action_log ON "user_action_log";
CREATE TRIGGER grs_ledger_user_action_log AFTER INSERT ON "user_action_log"
  FOR EACH ROW EXECUTE FUNCTION grs_ledger_append();

-- Indexes so the unified audit feed can page every source by time.
CREATE INDEX IF NOT EXISTS "client_audit_changed_at_idx" ON "client_audit"("changed_at" DESC, "id" DESC);
CREATE INDEX IF NOT EXISTS "account_audit_at_idx" ON "account_audit"("at" DESC, "id" DESC);
CREATE INDEX IF NOT EXISTS "security_events_at_idx" ON "security_events"("at" DESC, "id" DESC);
CREATE INDEX IF NOT EXISTS "user_sessions_started_at_idx" ON "user_sessions"("started_at" DESC, "id" DESC);
CREATE INDEX IF NOT EXISTS "access_log_at_id_idx" ON "access_log"("at" DESC, "id" DESC);

-- Retention: same 400-day window as access_log / security_events. Ledger rows are kept, so the
-- hash chain stays verifiable after old action rows are removed. Schedule next to grs_run_retention()
-- (e.g. SELECT cron.schedule('grs-action-log-retention', '15 3 * * *', 'SELECT grs_run_action_log_retention()');).
CREATE OR REPLACE FUNCTION grs_run_action_log_retention() RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE n bigint;
BEGIN
  DELETE FROM user_action_log WHERE at < now() - interval '400 days';
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION grs_run_action_log_retention() FROM PUBLIC;
