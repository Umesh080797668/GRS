-- =============================================================================
-- GRS Database Migration 17: SDA programme entries no longer record a time
--   Activities and upcoming programmes are tracked per day only.
--   WARNING: permanently removes the entry_time column. Take a backup first.
-- =============================================================================
-- lint-allow: drop-column: entry_time is no longer sent or read by app 1.x clients (contract step, DTO still tolerates the field)
BEGIN;

ALTER TABLE "sda_programme_entries" DROP COLUMN IF EXISTS "entry_time";

COMMIT;
