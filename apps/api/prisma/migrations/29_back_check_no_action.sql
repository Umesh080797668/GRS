-- Lets a supervisor close a flagged record without a household visit. Widens the allowed values only.
BEGIN;
ALTER TABLE "back_checks" DROP CONSTRAINT IF EXISTS "back_checks_outcome_check";
ALTER TABLE "back_checks" ADD CONSTRAINT "back_checks_outcome_check"
  CHECK ("outcome" IN ('confirmed','needs_correction','not_reached','no_action'));
COMMIT;
