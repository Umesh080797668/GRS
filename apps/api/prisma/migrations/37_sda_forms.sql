-- Extra questions for the SDA forms. Apply after 36 and before deploying the API.
BEGIN;

-- lint-allow: alter-type: widens VARCHAR(10) to VARCHAR(20), a metadata-only change in PostgreSQL
ALTER TABLE "form_versions" ALTER COLUMN "target" TYPE VARCHAR(20);
ALTER TABLE "form_versions" DROP CONSTRAINT IF EXISTS "form_versions_target_check";
ALTER TABLE "form_versions" ADD CONSTRAINT "form_versions_target_check" CHECK ("target" IN
  ('client','household','sda_profile','sda_school','sda_institute','sda_plan','sda_activity','sda_upcoming'));
-- For sda_* versions "pilot_gn_ids" holds DS division ids.

-- "subject" is the record id; the DS id for the profile; "<ds id>:<year>" for the plan.
CREATE TABLE IF NOT EXISTS "sda_form_answers" (
  "id"              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "target"          VARCHAR(20) NOT NULL,
  "subject"         VARCHAR(80) NOT NULL,
  "ds_id"           UUID NOT NULL REFERENCES "divisional_secretariats"("id") ON DELETE CASCADE,
  "form_version_id" UUID NOT NULL REFERENCES "form_versions"("id"),
  "answers"         TEXT NOT NULL,
  "answered_by"     UUID NOT NULL,
  "updated_at"      TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  UNIQUE ("target", "subject", "form_version_id")
);
CREATE INDEX IF NOT EXISTS "sda_form_answers_ds" ON "sda_form_answers" ("ds_id");

CREATE OR REPLACE FUNCTION "purge_sda_form_answers"() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  DELETE FROM "sda_form_answers" WHERE "target" = ANY (TG_ARGV) AND "subject" = OLD."id"::text;
  RETURN OLD;
END $$;
DROP TRIGGER IF EXISTS "sda_schools_purge_answers" ON "sda_schools";
CREATE TRIGGER "sda_schools_purge_answers" AFTER DELETE ON "sda_schools"
  FOR EACH ROW EXECUTE FUNCTION "purge_sda_form_answers"('sda_school');
DROP TRIGGER IF EXISTS "sda_institutes_purge_answers" ON "sda_vocational_institutes";
CREATE TRIGGER "sda_institutes_purge_answers" AFTER DELETE ON "sda_vocational_institutes"
  FOR EACH ROW EXECUTE FUNCTION "purge_sda_form_answers"('sda_institute');
DROP TRIGGER IF EXISTS "sda_entries_purge_answers" ON "sda_programme_entries";
CREATE TRIGGER "sda_entries_purge_answers" AFTER DELETE ON "sda_programme_entries"
  FOR EACH ROW EXECUTE FUNCTION "purge_sda_form_answers"('sda_activity', 'sda_upcoming');

ALTER TABLE "sda_form_answers" ENABLE ROW LEVEL SECURITY;

COMMIT;
