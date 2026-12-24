-- 25_device_commands.sql
-- Remote lock / wipe commands for lost or compromised field devices, delivered the next time the device contacts the
-- API (see docs/security/mobile-hardening.md §3). A command targets one account and optionally one installation
-- (`device_id`, the app's install UUID that it already sends with sync pushes); NULL means every device of the account.
CREATE TABLE IF NOT EXISTS "device_commands" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "profile_id" UUID NOT NULL,
    "device_id" VARCHAR(64),
    "command" VARCHAR(10) NOT NULL,
    "reason" VARCHAR(200),
    "issued_by" UUID,
    "issued_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(6) NOT NULL DEFAULT (CURRENT_TIMESTAMP + INTERVAL '30 days'),
    "acked_at" TIMESTAMPTZ(6),
    CONSTRAINT "device_commands_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "device_commands_command_check" CHECK ("command" IN ('lock', 'wipe')),
    CONSTRAINT "device_commands_profile_id_fkey" FOREIGN KEY ("profile_id")
      REFERENCES "profiles"("id") ON DELETE CASCADE
);

-- Pending-command lookup for a signed-in device.
CREATE INDEX IF NOT EXISTS "device_commands_pending_idx"
  ON "device_commands"("profile_id", "device_id") WHERE "acked_at" IS NULL;

ALTER TABLE "device_commands" ENABLE ROW LEVEL SECURITY;

-- Chain issuance and acknowledgement into the tamper-evident audit ledger like other security tables.
DROP TRIGGER IF EXISTS grs_ledger_device_commands ON "device_commands";
CREATE TRIGGER grs_ledger_device_commands AFTER INSERT ON "device_commands"
  FOR EACH ROW EXECUTE FUNCTION grs_ledger_append();
