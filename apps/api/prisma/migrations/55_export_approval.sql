-- Export approval (roadmap 1), step 2 of 2: approval fields, database rules and the download log.
-- Apply after migration 54, then deploy the API straight away: an older API cannot create exports once
-- export_jobs_approved_before_run exists.
BEGIN;

ALTER TABLE export_jobs ADD COLUMN IF NOT EXISTS reason TEXT;
ALTER TABLE export_jobs ADD COLUMN IF NOT EXISTS approver_id UUID REFERENCES profiles(id) ON DELETE RESTRICT;
ALTER TABLE export_jobs ADD COLUMN IF NOT EXISTS decided_at TIMESTAMPTZ(6);
ALTER TABLE export_jobs ADD COLUMN IF NOT EXISTS rejection_note TEXT;
ALTER TABLE export_jobs ADD COLUMN IF NOT EXISTS file_sha256 VARCHAR(64);

-- Anything still waiting to run was never approved.
UPDATE export_jobs
SET status = 'pending_approval', locked_at = NULL, attempts = 0, expires_at = now() + interval '7 days'
WHERE status IN ('queued', 'running') AND approver_id IS NULL;

-- Nobody approves their own request.
ALTER TABLE export_jobs DROP CONSTRAINT IF EXISTS export_jobs_no_self_approval;
ALTER TABLE export_jobs ADD CONSTRAINT export_jobs_no_self_approval
  CHECK (approver_id IS NULL OR approver_id <> requested_by);

-- A job cannot be queued, run or finished without an approver. NOT VALID leaves finished jobs from before
-- this migration in place; the API refuses to download them and they expire within 24 hours.
ALTER TABLE export_jobs DROP CONSTRAINT IF EXISTS export_jobs_approved_before_run;
ALTER TABLE export_jobs ADD CONSTRAINT export_jobs_approved_before_run
  CHECK (status NOT IN ('queued', 'running', 'done') OR approver_id IS NOT NULL) NOT VALID;

-- A request waiting for approval also blocks an identical second request.
DROP INDEX IF EXISTS export_jobs_active_dedupe_uidx;
CREATE UNIQUE INDEX export_jobs_active_dedupe_uidx
  ON export_jobs (requested_by, dedupe_key)
  WHERE dedupe_key IS NOT NULL AND status IN ('pending_approval', 'queued', 'running');

CREATE TABLE IF NOT EXISTS export_downloads (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id      UUID NOT NULL REFERENCES export_jobs(id) ON DELETE CASCADE,
  user_id     UUID NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
  role        VARCHAR(30) NOT NULL,
  ip          VARCHAR(45),
  user_agent  VARCHAR(200),
  file_sha256 VARCHAR(64),
  at          TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS export_downloads_job_idx ON export_downloads (job_id, at);
CREATE INDEX IF NOT EXISTS export_downloads_user_idx ON export_downloads (user_id, at);

-- API-only table: row-level security on with no policy, so direct database roles read nothing.
ALTER TABLE export_downloads ENABLE ROW LEVEL SECURITY;
ALTER TABLE export_downloads FORCE ROW LEVEL SECURITY;

COMMIT;
