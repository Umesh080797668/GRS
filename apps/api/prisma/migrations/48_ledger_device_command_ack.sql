-- Records lock / wipe acknowledgements in the audit ledger, not only issuance.
BEGIN;
DROP TRIGGER IF EXISTS grs_ledger_device_command_ack ON "device_commands";
CREATE TRIGGER grs_ledger_device_command_ack AFTER UPDATE OF acked_at ON "device_commands"
  FOR EACH ROW WHEN (OLD.acked_at IS NULL AND NEW.acked_at IS NOT NULL)
  EXECUTE FUNCTION grs_ledger_append();
COMMIT;
