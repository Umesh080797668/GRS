-- =============================================================================
-- GRS Database Migration 14: SDA programmes 6-14
--   Adds the typed description used by "Special Program" and "Other".
--   (Leave / holiday programmes store no place and no beneficiary count.)
-- =============================================================================
ALTER TABLE "sda_programme_entries"
  ADD COLUMN IF NOT EXISTS "activity_text" VARCHAR(255);
