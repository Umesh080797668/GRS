-- The activity list sorts offline accounts by last_active_at: fill any gap from the login time.
-- The index serves "latest session per account" for the platform filter.
BEGIN;

UPDATE profiles SET last_active_at = last_login_at
WHERE last_active_at IS NULL AND last_login_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS user_sessions_profile_latest_idx
  ON user_sessions (profile_id, last_active_at DESC, started_at DESC);

COMMIT;
