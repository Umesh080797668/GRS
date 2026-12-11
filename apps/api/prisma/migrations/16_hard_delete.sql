-- =============================================================================
-- GRS Database Migration 16: permanent deletion
--   Deleting a household or client now removes the row. deleted_records keeps
--   IDs only (no names, phones or addresses) so that phones can drop their
--   local copy and a deleted record cannot be uploaded again.
--
--   WARNING: this permanently removes rows that were soft-deleted earlier.
--   Take a backup first.
-- =============================================================================
BEGIN;

CREATE TABLE IF NOT EXISTS "deleted_records" (
    "id" UUID NOT NULL,
    "entity" VARCHAR(10) NOT NULL,
    "district_id" UUID NOT NULL,
    "ds_id" UUID NOT NULL,
    "gn_id" UUID NOT NULL,
    "team_id" UUID,
    "created_by" UUID,
    "collected_by" UUID,
    "deleted_by" UUID,
    "deleted_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "deleted_records_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "deleted_records_entity_deleted_at_idx"
    ON "deleted_records"("entity", "deleted_at", "id");
ALTER TABLE "deleted_records" ENABLE ROW LEVEL SECURITY;

-- Clients that were soft-deleted before this change
INSERT INTO "deleted_records"
    (id, entity, district_id, ds_id, gn_id, team_id, collected_by, deleted_by, deleted_at)
SELECT id, 'client', district_id, ds_id, gn_id, team_id, collected_by, updated_by, deleted_at
FROM "clients" WHERE deleted_at IS NOT NULL
ON CONFLICT (id) DO NOTHING;

UPDATE "clients" SET duplicate_of = NULL
WHERE duplicate_of IN (SELECT id FROM "clients" WHERE deleted_at IS NOT NULL);
DELETE FROM "duplicate_candidates"
WHERE client_a IN (SELECT id FROM "clients" WHERE deleted_at IS NOT NULL)
   OR client_b IN (SELECT id FROM "clients" WHERE deleted_at IS NOT NULL);
DELETE FROM "client_audit"
WHERE client_id IN (SELECT id FROM "clients" WHERE deleted_at IS NOT NULL);
DELETE FROM "clients" WHERE deleted_at IS NOT NULL;

-- Households that were soft-deleted and have no remaining clients
INSERT INTO "deleted_records"
    (id, entity, district_id, ds_id, gn_id, team_id, created_by, deleted_by, deleted_at)
SELECT h.id, 'household', h.district_id, h.ds_id, h.gn_id, h.team_id, h.created_by, h.updated_by, h.deleted_at
FROM "households" h
WHERE h.deleted_at IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM "clients" c WHERE c.household_id = h.id)
ON CONFLICT (id) DO NOTHING;

DELETE FROM "households" h
WHERE h.deleted_at IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM "clients" c WHERE c.household_id = h.id);

-- New consent wording (consent.v1)
UPDATE "app_settings" SET value = '"consent.v1"'::jsonb, updated_at = NOW()
WHERE key = 'consent_version';

COMMIT;
