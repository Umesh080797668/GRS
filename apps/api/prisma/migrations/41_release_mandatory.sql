-- Keep a release's "mandatory" flag. Apply before deploying the API. Additive only.
ALTER TABLE "app_releases" ADD COLUMN IF NOT EXISTS "mandatory" BOOLEAN NOT NULL DEFAULT false;
