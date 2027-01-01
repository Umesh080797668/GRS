-- Erasure removes typed answers in the API and keeps fixed-choice ones for statistics.
-- Erasure also sets deleted_at, so the trigger must skip erased rows altogether.
-- A plain soft delete still removes every answer.
BEGIN;
DROP TRIGGER IF EXISTS "clients_purge_form_answers" ON "clients";
CREATE TRIGGER "clients_purge_form_answers" AFTER UPDATE OF "deleted_at", "name" ON "clients"
  FOR EACH ROW WHEN (NEW."deleted_at" IS NOT NULL AND NEW."name" IS DISTINCT FROM '[erased]')
  EXECUTE FUNCTION "purge_client_form_answers"();
COMMIT;
