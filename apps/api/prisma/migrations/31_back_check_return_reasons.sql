-- Why a record was returned for correction. Apply before deploying the API that writes it. Additive only.
-- Rows closed before this migration keep NULL and are reported as "not recorded".
BEGIN;
ALTER TABLE "back_checks" ADD COLUMN IF NOT EXISTS "return_reason" VARCHAR(30);
COMMIT;
