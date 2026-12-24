-- 26_client_diagnostics.sql
-- Scrubbed crash / ANR / error reports uploaded by the mobile app (see docs/security/mobile-hardening.md §5).
-- The app and the API both scrub personal data before anything is stored; rows are kept for 30 days.
CREATE TABLE IF NOT EXISTS "client_diagnostics" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "profile_id" UUID,
    "install_id" VARCHAR(64) NOT NULL,
    "app_version" VARCHAR(32),
    "category" VARCHAR(48) NOT NULL,
    "message" VARCHAR(2000) NOT NULL,
    "occurred_at" TIMESTAMPTZ(6) NOT NULL,
    "received_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "client_diagnostics_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "client_diagnostics_profile_id_fkey" FOREIGN KEY ("profile_id")
      REFERENCES "profiles"("id") ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS "client_diagnostics_received_idx" ON "client_diagnostics"("received_at" DESC);
CREATE INDEX IF NOT EXISTS "client_diagnostics_profile_received_idx" ON "client_diagnostics"("profile_id", "received_at" DESC);

ALTER TABLE "client_diagnostics" ENABLE ROW LEVEL SECURITY;

-- Retention: extend the daily job from migration 18 (same body plus the two new tables).
CREATE OR REPLACE FUNCTION grs_run_retention() RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
  n_tokens int; n_rate int; n_idem int; n_codes int; n_access int; n_events int; n_devices int;
  n_diag int; n_cmds int;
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
  DELETE FROM client_diagnostics WHERE received_at < now() - interval '30 days';
  GET DIAGNOSTICS n_diag = ROW_COUNT;
  -- Remote lock/wipe commands: keep the history for a year, but never purge one that is still waiting for its device.
  DELETE FROM device_commands WHERE issued_at < now() - interval '400 days' AND (acked_at IS NOT NULL OR expires_at < now());
  GET DIAGNOSTICS n_cmds = ROW_COUNT;
  RETURN jsonb_build_object('refresh_tokens', n_tokens, 'rate_limits', n_rate, 'idempotency_keys', n_idem,
    'email_codes', n_codes, 'access_log', n_access, 'security_events', n_events, 'login_devices', n_devices,
    'client_diagnostics', n_diag, 'device_commands', n_cmds);
END $$;
