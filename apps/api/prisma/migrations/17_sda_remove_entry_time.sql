-- =============================================================================
-- GRS Database Migration 17: SDA programme entries no longer record a time
--   Activities and upcoming programmes are tracked per day only.
--   WARNING: permanently removes the entry_time column. Take a backup first.
-- =============================================================================
BEGIN;

ALTER TABLE "sda_programme_entries" DROP COLUMN IF EXISTS "entry_time";

COMMIT;
