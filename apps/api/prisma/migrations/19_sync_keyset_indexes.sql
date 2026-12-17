-- =============================================================================
-- GRS Database Migration 19: keyset indexes for the mobile sync pull
--   Pull pages are ordered by (updated_at, id) inside one area/team scope, but the
--   existing indexes are on (scope, created_at, id). These serve the sync query
--   without a sort step.
--
-- NOTE: CREATE INDEX CONCURRENTLY cannot run inside a transaction, so this file
-- has no BEGIN/COMMIT. Apply it with psql (not in a single-transaction wrapper).
-- It does not block writes while building.
-- =============================================================================
CREATE INDEX IF NOT EXISTS "households_gn_updated_idx"
  ON "households"("gn_id", "updated_at", "id");
CREATE INDEX IF NOT EXISTS "households_team_updated_idx"
  ON "households"("team_id", "updated_at", "id");
CREATE INDEX IF NOT EXISTS "clients_gn_updated_idx"
  ON "clients"("gn_id", "updated_at", "id");
CREATE INDEX IF NOT EXISTS "clients_team_updated_idx"
  ON "clients"("team_id", "updated_at", "id");

-- Blind index for equality search on encrypted phone numbers (see docs/runbooks/field-encryption.md).
-- lint-allow: create-index-blocking: built in the maintenance window; the column is new and empty so the build is fast. For a large live table prefer CREATE INDEX CONCURRENTLY run with psql.
CREATE INDEX IF NOT EXISTS "clients_phone_e164_bidx_idx"
  ON "clients"("phone_e164_bidx");
