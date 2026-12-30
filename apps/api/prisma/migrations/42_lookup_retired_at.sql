-- When a lookup code was retired, so records collected before then still sync.
-- Apply before deploying the API. Additive only.
ALTER TABLE "lookup_values" ADD COLUMN IF NOT EXISTS "retired_at" TIMESTAMPTZ(6);

-- Codes already retired have no known date: accept records collected up to now.
UPDATE "lookup_values" SET "retired_at" = now() WHERE "is_active" = false AND "retired_at" IS NULL;

CREATE OR REPLACE FUNCTION set_lookup_retired_at() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.is_active THEN
    NEW.retired_at := NULL;
  ELSIF OLD.is_active THEN
    NEW.retired_at := now();
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_lookup_retired_at ON "lookup_values";
CREATE TRIGGER trg_lookup_retired_at BEFORE UPDATE OF is_active ON "lookup_values"
  FOR EACH ROW EXECUTE FUNCTION set_lookup_retired_at();
