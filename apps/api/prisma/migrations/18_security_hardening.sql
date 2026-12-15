-- =============================================================================
-- GRS Database Migration 18: security hardening
--   * refresh-token families + session metadata (reuse detection, device list)
--   * MFA (TOTP) factors and recovery codes
--   * idempotency keys for retried writes
--   * known-device tracking and security events
--   * tamper-evident audit ledger (hash chain, append-only)
--   * retention function and supporting indexes
--   Additive only (expand step): safe to run before the new API is deployed.
-- =============================================================================
-- lint-allow: alter-type: varchar(20/50) -> text only widens the column (metadata-only change in PostgreSQL, no table rewrite)
BEGIN;

-- -----------------------------------------------------------------------------
-- 1. Refresh-token families and session metadata
-- -----------------------------------------------------------------------------
ALTER TABLE "refresh_tokens" ADD COLUMN IF NOT EXISTS "family_id" UUID;
ALTER TABLE "refresh_tokens" ADD COLUMN IF NOT EXISTS "client_type" VARCHAR(20);
ALTER TABLE "refresh_tokens" ADD COLUMN IF NOT EXISTS "user_agent" VARCHAR(200);
ALTER TABLE "refresh_tokens" ADD COLUMN IF NOT EXISTS "created_ip" VARCHAR(45);
ALTER TABLE "refresh_tokens" ADD COLUMN IF NOT EXISTS "last_used_at" TIMESTAMPTZ(6);
UPDATE "refresh_tokens" SET "family_id" = "id" WHERE "family_id" IS NULL;
CREATE INDEX IF NOT EXISTS "refresh_tokens_family_id_idx" ON "refresh_tokens"("family_id");
CREATE INDEX IF NOT EXISTS "refresh_tokens_profile_active_idx"
  ON "refresh_tokens"("profile_id", "revoked_at", "expires_at");

-- -----------------------------------------------------------------------------
-- 2. MFA
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS "mfa_factors" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "profile_id" UUID NOT NULL,
    "secret_enc" TEXT NOT NULL,
    "confirmed_at" TIMESTAMPTZ(6),
    "last_used_step" BIGINT NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "mfa_factors_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "mfa_factors_profile_id_key" UNIQUE ("profile_id"),
    CONSTRAINT "mfa_factors_profile_id_fkey" FOREIGN KEY ("profile_id")
      REFERENCES "profiles"("id") ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS "mfa_recovery_codes" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "profile_id" UUID NOT NULL,
    "code_hash" VARCHAR(64) NOT NULL,
    "used_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "mfa_recovery_codes_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "mfa_recovery_codes_profile_id_fkey" FOREIGN KEY ("profile_id")
      REFERENCES "profiles"("id") ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS "mfa_recovery_codes_profile_idx" ON "mfa_recovery_codes"("profile_id");

-- -----------------------------------------------------------------------------
-- 3. Idempotency keys
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS "idempotency_keys" (
    "profile_id" UUID NOT NULL,
    "key" VARCHAR(100) NOT NULL,
    "method" VARCHAR(10) NOT NULL,
    "path" VARCHAR(200) NOT NULL,
    "request_hash" VARCHAR(64) NOT NULL,
    "status_code" INTEGER,
    "response_body" JSONB,
    "locked_until" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "idempotency_keys_pkey" PRIMARY KEY ("profile_id", "key")
);
CREATE INDEX IF NOT EXISTS "idempotency_keys_expires_idx" ON "idempotency_keys"("expires_at");
ALTER TABLE "idempotency_keys" ENABLE ROW LEVEL SECURITY;

-- -----------------------------------------------------------------------------
-- 4. Known devices and security events
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS "login_devices" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "profile_id" UUID NOT NULL,
    "fingerprint" VARCHAR(64) NOT NULL,
    "label" VARCHAR(120),
    "first_seen_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_seen_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_ip" VARCHAR(45),
    CONSTRAINT "login_devices_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "login_devices_profile_fp_key" UNIQUE ("profile_id", "fingerprint"),
    CONSTRAINT "login_devices_profile_id_fkey" FOREIGN KEY ("profile_id")
      REFERENCES "profiles"("id") ON DELETE CASCADE
);
ALTER TABLE "login_devices" ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS "security_events" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "profile_id" UUID,
    "event_type" VARCHAR(50) NOT NULL,
    "ip" VARCHAR(45),
    "user_agent" VARCHAR(200),
    "meta" JSONB NOT NULL DEFAULT '{}'::jsonb,
    "at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "security_events_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "security_events_profile_at_idx" ON "security_events"("profile_id", "at");
CREATE INDEX IF NOT EXISTS "security_events_type_at_idx" ON "security_events"("event_type", "at");
ALTER TABLE "security_events" ENABLE ROW LEVEL SECURITY;

-- -----------------------------------------------------------------------------
-- 5. Tamper-evident audit ledger
--    Every insert into an audited table also appends a row here holding only a
--    SHA-256 of the audited row (no personal data) chained to the previous
--    ledger row. The ledger cannot be updated or deleted, so edits or removals
--    in the source tables are detectable and erasing a person's data does not
--    break the chain.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS "audit_ledger" (
    "chain_seq" BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    "source_table" VARCHAR(60) NOT NULL,
    "source_id" TEXT NOT NULL,
    "payload_hash" CHAR(64) NOT NULL,
    "at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "prev_hash" CHAR(64),
    "row_hash" CHAR(64) NOT NULL
);
CREATE INDEX IF NOT EXISTS "audit_ledger_source_idx" ON "audit_ledger"("source_table", "source_id");
ALTER TABLE "audit_ledger" ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION grs_ledger_append() RETURNS trigger
LANGUAGE plpgsql
SET timezone = 'UTC'
AS $$
DECLARE
  prev text;
  seq bigint;
  payload text;
  src_id text;
  stamp timestamptz := clock_timestamp();
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('grs_audit_ledger', 0));
  SELECT row_hash INTO prev FROM audit_ledger ORDER BY chain_seq DESC LIMIT 1;
  payload := encode(sha256(convert_to(to_jsonb(NEW)::text, 'UTF8')), 'hex');
  src_id := COALESCE(to_jsonb(NEW)->>'id', '');
  seq := nextval(pg_get_serial_sequence('audit_ledger', 'chain_seq'));
  -- chain_seq is GENERATED ALWAYS, so insert it explicitly through OVERRIDING.
  INSERT INTO audit_ledger (chain_seq, source_table, source_id, payload_hash, at, prev_hash, row_hash)
  OVERRIDING SYSTEM VALUE
  VALUES (
    seq, TG_TABLE_NAME, src_id, payload, stamp, prev,
    encode(sha256(convert_to(
      COALESCE(prev, 'GENESIS') || '|' || seq::text || '|' || TG_TABLE_NAME || '|' ||
      src_id || '|' || payload || '|' || to_char(stamp AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US'),
      'UTF8')), 'hex')
  );
  RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION grs_ledger_immutable() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'audit_ledger is append-only' USING ERRCODE = 'insufficient_privilege';
END $$;

DROP TRIGGER IF EXISTS grs_ledger_no_change ON "audit_ledger";
CREATE TRIGGER grs_ledger_no_change BEFORE UPDATE OR DELETE ON "audit_ledger"
  FOR EACH ROW EXECUTE FUNCTION grs_ledger_immutable();
DROP TRIGGER IF EXISTS grs_ledger_no_truncate ON "audit_ledger";
CREATE TRIGGER grs_ledger_no_truncate BEFORE TRUNCATE ON "audit_ledger"
  FOR EACH STATEMENT EXECUTE FUNCTION grs_ledger_immutable();

-- Audited sources. DROP/CREATE keeps the migration re-runnable.
DROP TRIGGER IF EXISTS grs_ledger_account_audit ON "account_audit";
CREATE TRIGGER grs_ledger_account_audit AFTER INSERT ON "account_audit"
  FOR EACH ROW EXECUTE FUNCTION grs_ledger_append();
DROP TRIGGER IF EXISTS grs_ledger_client_audit ON "client_audit";
CREATE TRIGGER grs_ledger_client_audit AFTER INSERT ON "client_audit"
  FOR EACH ROW EXECUTE FUNCTION grs_ledger_append();
DROP TRIGGER IF EXISTS grs_ledger_access_log ON "access_log";
CREATE TRIGGER grs_ledger_access_log AFTER INSERT ON "access_log"
  FOR EACH ROW EXECUTE FUNCTION grs_ledger_append();
DROP TRIGGER IF EXISTS grs_ledger_security_events ON "security_events";
CREATE TRIGGER grs_ledger_security_events AFTER INSERT ON "security_events"
  FOR EACH ROW EXECUTE FUNCTION grs_ledger_append();

-- Returns NULL when the chain is intact, otherwise the first broken chain_seq.
CREATE OR REPLACE FUNCTION grs_verify_audit_ledger() RETURNS bigint
LANGUAGE plpgsql
SET timezone = 'UTC'
AS $$
DECLARE
  r record;
  prev text := NULL;
  first_row boolean := true;
  expected text;
BEGIN
  FOR r IN SELECT * FROM audit_ledger ORDER BY chain_seq LOOP
    IF NOT first_row AND r.prev_hash IS DISTINCT FROM prev THEN
      RETURN r.chain_seq;
    END IF;
    expected := encode(sha256(convert_to(
      COALESCE(r.prev_hash, 'GENESIS') || '|' || r.chain_seq::text || '|' || r.source_table || '|' ||
      r.source_id || '|' || r.payload_hash || '|' || to_char(r.at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US'),
      'UTF8')), 'hex');
    IF expected <> r.row_hash THEN
      RETURN r.chain_seq;
    END IF;
    prev := r.row_hash;
    first_row := false;
  END LOOP;
  RETURN NULL;
END $$;

-- Current head of the chain: publish this value to write-once storage (see docs/runbooks/audit-ledger.md).
CREATE OR REPLACE FUNCTION grs_audit_ledger_head() RETURNS TABLE(chain_seq bigint, row_hash text, at timestamptz)
LANGUAGE sql STABLE AS $$
  SELECT chain_seq, row_hash::text, at FROM audit_ledger ORDER BY chain_seq DESC LIMIT 1
$$;

-- -----------------------------------------------------------------------------
-- 6. Retention (see docs/privacy/retention-policy.md). Audited tables are only
--    purged by age; the ledger keeps their hashes.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION grs_run_retention() RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
  n_tokens int; n_rate int; n_idem int; n_codes int; n_access int; n_events int; n_devices int;
BEGIN
  DELETE FROM refresh_tokens WHERE expires_at < now() - interval '30 days' OR (revoked_at IS NOT NULL AND revoked_at < now() - interval '30 days');
  GET DIAGNOSTICS n_tokens = ROW_COUNT;
  DELETE FROM rate_limits WHERE window_start < now() - interval '1 day';
  GET DIAGNOSTICS n_rate = ROW_COUNT;
  DELETE FROM idempotency_keys WHERE expires_at < now();
  GET DIAGNOSTICS n_idem = ROW_COUNT;
  DELETE FROM email_codes WHERE expires_at < now() - interval '7 days';
  GET DIAGNOSTICS n_codes = ROW_COUNT;
  DELETE FROM access_log WHERE at < now() - interval '400 days';
  GET DIAGNOSTICS n_access = ROW_COUNT;
  DELETE FROM security_events WHERE at < now() - interval '400 days';
  GET DIAGNOSTICS n_events = ROW_COUNT;
  DELETE FROM login_devices WHERE last_seen_at < now() - interval '400 days';
  GET DIAGNOSTICS n_devices = ROW_COUNT;
  RETURN jsonb_build_object('refresh_tokens', n_tokens, 'rate_limits', n_rate, 'idempotency_keys', n_idem,
    'email_codes', n_codes, 'access_log', n_access, 'security_events', n_events, 'login_devices', n_devices);
END $$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'grs-retention';
    PERFORM cron.schedule('grs-retention', '30 20 * * *', 'SELECT grs_run_retention()');
  ELSE
    RAISE NOTICE 'pg_cron not available: run SELECT grs_run_retention() daily from your scheduler.';
  END IF;
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'Could not schedule grs-retention: %', SQLERRM;
END $$;

-- -----------------------------------------------------------------------------
-- 7. Field-encryption support: blind-index columns and room for ciphertext.
--    Columns are widened now (expand step) and populated by
--    scripts/encrypt-existing-data.cjs when FIELD_ENCRYPTION_ENABLED is turned on.
-- -----------------------------------------------------------------------------
ALTER TABLE "clients" ALTER COLUMN "phone_e164" TYPE TEXT;
ALTER TABLE "clients" ALTER COLUMN "phone_raw" TYPE TEXT;
ALTER TABLE "profiles" ALTER COLUMN "phone_e164" TYPE TEXT;
ALTER TABLE "clients" ADD COLUMN IF NOT EXISTS "phone_e164_bidx" CHAR(64);
ALTER TABLE "profiles" ADD COLUMN IF NOT EXISTS "phone_e164_bidx" CHAR(64);
-- clients_phone_e164_bidx_idx is created CONCURRENTLY in migration 19 (large table).
CREATE INDEX IF NOT EXISTS "profiles_phone_e164_bidx_idx" ON "profiles"("phone_e164_bidx");

-- -----------------------------------------------------------------------------
-- 8. Background job queue semantics for export_jobs (Postgres-backed, no extra infra):
--    attempts/backoff, stale-job recovery, dead-letter (status=failed with
--    attempts >= max_attempts) and duplicate protection.
-- -----------------------------------------------------------------------------
ALTER TABLE "export_jobs" ADD COLUMN IF NOT EXISTS "attempts" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "export_jobs" ADD COLUMN IF NOT EXISTS "max_attempts" INTEGER NOT NULL DEFAULT 3;
ALTER TABLE "export_jobs" ADD COLUMN IF NOT EXISTS "next_run_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE "export_jobs" ADD COLUMN IF NOT EXISTS "locked_at" TIMESTAMPTZ(6);
ALTER TABLE "export_jobs" ADD COLUMN IF NOT EXISTS "dedupe_key" VARCHAR(64);
CREATE INDEX IF NOT EXISTS "export_jobs_claim_idx" ON "export_jobs"("status", "next_run_at");
CREATE UNIQUE INDEX IF NOT EXISTS "export_jobs_active_dedupe_uidx"
  ON "export_jobs"("requested_by", "dedupe_key")
  WHERE "dedupe_key" IS NOT NULL AND "status" IN ('queued', 'running');

COMMIT;
