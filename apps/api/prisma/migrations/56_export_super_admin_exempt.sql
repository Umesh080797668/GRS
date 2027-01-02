-- Super Admin exports need no approval (D22). Apply after 55, then deploy the API and dashboard.
BEGIN;

ALTER TABLE export_jobs ADD COLUMN IF NOT EXISTS approval_exempt BOOLEAN NOT NULL DEFAULT false;

-- A job still cannot be queued, run or finished without an approver, unless it is marked exempt.
ALTER TABLE export_jobs DROP CONSTRAINT IF EXISTS export_jobs_approved_before_run;
ALTER TABLE export_jobs ADD CONSTRAINT export_jobs_approved_before_run
  CHECK (status NOT IN ('queued', 'running', 'done') OR approver_id IS NOT NULL OR approval_exempt) NOT VALID;

-- Only a Super Admin's own request can be marked exempt.
CREATE OR REPLACE FUNCTION grs_check_export_exempt() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.approval_exempt AND NOT EXISTS (
    SELECT 1 FROM profiles WHERE id = NEW.requested_by AND role = 'super_admin'
  ) THEN
    RAISE EXCEPTION 'Only a super admin export can skip approval' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS export_jobs_exempt_super_admin ON export_jobs;
CREATE TRIGGER export_jobs_exempt_super_admin
  BEFORE INSERT OR UPDATE OF approval_exempt, requested_by ON export_jobs
  FOR EACH ROW EXECUTE FUNCTION grs_check_export_exempt();

-- Super Admin requests still waiting would block a new identical one. Close them so they can be made again.
UPDATE export_jobs SET status = 'expired'
WHERE status = 'pending_approval'
  AND requested_by IN (SELECT id FROM profiles WHERE role = 'super_admin');

COMMIT;
