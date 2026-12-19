-- Per-flavor app releases: the all-in-one app ("full") and one app per level
-- (sda, dc, cdc, team) are published separately. Existing rows are "full".
ALTER TABLE "app_releases"
  ADD COLUMN IF NOT EXISTS "flavor" VARCHAR(10) NOT NULL DEFAULT 'full';

DROP INDEX IF EXISTS "app_releases_version_key";
CREATE UNIQUE INDEX IF NOT EXISTS "app_releases_version_flavor_key"
  ON "app_releases"("version", "flavor");
