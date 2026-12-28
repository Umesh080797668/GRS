-- When a house was last reopened, so a finish tapped before that cannot undo it.
-- Apply before deploying the API.
ALTER TABLE "households" ADD COLUMN IF NOT EXISTS "reopened_at" TIMESTAMPTZ(6);
