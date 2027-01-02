-- Device fleet health (roadmap 5): the latest state each phone reported, one row per account and install.
-- Holds no citizen data. Apply before deploying the API.
BEGIN;

CREATE TABLE IF NOT EXISTS device_status (
  profile_id      UUID         NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  install_id      VARCHAR(64)  NOT NULL,
  app_version     VARCHAR(32),
  flavor          VARCHAR(10),
  last_sync_at    TIMESTAMPTZ(6),
  free_storage_mb INTEGER,
  battery_percent SMALLINT     CHECK (battery_percent BETWEEN 0 AND 100),
  queue_count     INTEGER      CHECK (queue_count >= 0),
  -- Since when the queue has not been empty.
  queue_since     TIMESTAMPTZ(6),
  last_error_code VARCHAR(64),
  first_seen_at   TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_seen_at    TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (profile_id, install_id)
);

CREATE INDEX IF NOT EXISTS device_status_last_seen_idx ON device_status (last_seen_at);

-- No policies on purpose: only the API's own connection reads or writes this table, and it scopes by area.
ALTER TABLE device_status ENABLE ROW LEVEL SECURITY;

COMMIT;
