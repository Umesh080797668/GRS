-- GPS verification (Decision D15): one fix per record, used only to choose records for a human back-check.
-- Apply before deploying the API that writes these tables. Additive only.
BEGIN;

CREATE TABLE IF NOT EXISTS "client_locations" (
  "client_id"    UUID PRIMARY KEY REFERENCES "clients"("id") ON DELETE CASCADE,
  "household_id" UUID NOT NULL,
  "status"       VARCHAR(12) NOT NULL CHECK ("status" IN ('ok','denied','unavailable')),
  "latitude"     DOUBLE PRECISION,
  "longitude"    DOUBLE PRECISION,
  "accuracy_m"   REAL,
  "is_mock"      BOOLEAN NOT NULL DEFAULT false,
  "captured_at"  TIMESTAMPTZ(6),
  "received_at"  TIMESTAMPTZ(6) NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "client_locations_household_idx" ON "client_locations"("household_id");
CREATE INDEX IF NOT EXISTS "client_locations_received_idx" ON "client_locations"("received_at");

CREATE TABLE IF NOT EXISTS "back_checks" (
  "id"          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "client_id"   UUID NOT NULL UNIQUE REFERENCES "clients"("id") ON DELETE CASCADE,
  "reasons"     TEXT[] NOT NULL,
  "selected_by" UUID NOT NULL,
  "selected_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  "outcome"     VARCHAR(20) CHECK ("outcome" IN ('confirmed','needs_correction','not_reached')),
  "note"        VARCHAR(500),
  "checked_by"  UUID,
  "checked_at"  TIMESTAMPTZ(6)
);

-- RLS on with no policies: only the API can read or write.
ALTER TABLE "client_locations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "back_checks" ENABLE ROW LEVEL SECURITY;

-- Coordinates are kept 180 days.
CREATE OR REPLACE FUNCTION grs_purge_client_locations() RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE n bigint;
BEGIN
  DELETE FROM client_locations WHERE received_at < now() - interval '180 days';
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION grs_purge_client_locations() FROM PUBLIC;

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.schedule('grs-location-retention', '25 3 * * *', 'SELECT grs_purge_client_locations()');
  END IF;
END $$;

COMMIT;
