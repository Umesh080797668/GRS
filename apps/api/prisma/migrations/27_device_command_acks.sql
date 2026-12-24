-- An account-wide command (device_id IS NULL) must run on every phone of the account, so one phone's acknowledgement
-- cannot close it. Each phone that has executed it is recorded here; the command stays open until it expires.
ALTER TABLE "device_commands"
  ADD COLUMN IF NOT EXISTS "acked_device_ids" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
