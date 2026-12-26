-- Versioned extra questions, piloted in a few GN areas before national release. Apply before deploying the API. Additive only.
BEGIN;

CREATE TABLE IF NOT EXISTS "form_versions" (
  "id"           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "version"      SERIAL UNIQUE,
  "title"        VARCHAR(150) NOT NULL,
  "target"       VARCHAR(10) NOT NULL DEFAULT 'client' CHECK ("target" IN ('client','household')),
  "status"       VARCHAR(10) NOT NULL DEFAULT 'draft' CHECK ("status" IN ('draft','pilot','national','retired')),
  "questions"    JSONB NOT NULL,
  "pilot_gn_ids" UUID[] NOT NULL DEFAULT '{}',
  "created_by"   UUID NOT NULL,
  "created_at"   TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  "published_at" TIMESTAMPTZ(6)
);
-- At most one live pilot and one live national version per form.
CREATE UNIQUE INDEX IF NOT EXISTS "form_versions_one_live" ON "form_versions" ("target", "status") WHERE "status" IN ('pilot','national');

-- "answers" is the whole answer set, encrypted by the API (field encryption).
CREATE TABLE IF NOT EXISTS "form_answers" (
  "id"              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "client_id"       UUID REFERENCES "clients"("id") ON DELETE CASCADE,
  "household_id"    UUID REFERENCES "households"("id") ON DELETE CASCADE,
  "form_version_id" UUID NOT NULL REFERENCES "form_versions"("id"),
  "answers"         TEXT NOT NULL,
  "answered_by"     UUID NOT NULL,
  "updated_at"      TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  CHECK (num_nonnulls("client_id", "household_id") = 1),
  UNIQUE ("client_id", "form_version_id"),
  UNIQUE ("household_id", "form_version_id")
);

-- Soft delete and erasure remove the answers, whichever code path does it.
CREATE OR REPLACE FUNCTION "purge_client_form_answers"() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  DELETE FROM "form_answers" WHERE "client_id" = NEW."id";
  RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION "purge_household_form_answers"() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  DELETE FROM "form_answers" WHERE "household_id" = NEW."id";
  RETURN NEW;
END $$;
CREATE TRIGGER "clients_purge_form_answers" AFTER UPDATE OF "deleted_at", "name" ON "clients"
  FOR EACH ROW WHEN (NEW."deleted_at" IS NOT NULL OR NEW."name" = '[erased]')
  EXECUTE FUNCTION "purge_client_form_answers"();
CREATE TRIGGER "households_purge_form_answers" AFTER UPDATE OF "deleted_at" ON "households"
  FOR EACH ROW WHEN (NEW."deleted_at" IS NOT NULL)
  EXECUTE FUNCTION "purge_household_form_answers"();

-- RLS on with no policies: only the API can read or write.
ALTER TABLE "form_versions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "form_answers" ENABLE ROW LEVEL SECURITY;

COMMIT;
