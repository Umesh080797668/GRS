-- One row per visit to a house, to see who is being missed. Apply before deploying the API. Additive only.
BEGIN;

CREATE TABLE IF NOT EXISTS "household_visits" (
  "id"            UUID PRIMARY KEY, -- made on the phone, so a re-sent visit is stored once
  "household_id"  UUID NOT NULL REFERENCES "households"("id") ON DELETE CASCADE,
  "outcome"       VARCHAR(20) NOT NULL CHECK ("outcome" IN ('interviewed','partly','nobody_home','refused','vacant')),
  "visited_at"    TIMESTAMPTZ(6) NOT NULL,
  "missed_count"  INTEGER CHECK ("missed_count" BETWEEN 1 AND 30),
  "missed_reason" VARCHAR(20) CHECK ("missed_reason" IN ('at_work','studying','away','other')),
  "revisit_at"    TIMESTAMPTZ(6),
  "recorded_by"   UUID NOT NULL,
  "received_at"   TIMESTAMPTZ(6) NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "household_visits_household_idx" ON "household_visits"("household_id", "visited_at");

-- RLS on with no policies: only the API can read or write.
ALTER TABLE "household_visits" ENABLE ROW LEVEL SECURITY;

COMMIT;
