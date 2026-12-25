-- Back-check rounds: a uniform random sample (for an accuracy estimate) plus high-risk records.
BEGIN;

CREATE TABLE IF NOT EXISTS "back_check_rounds" (
  "id"           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "scope_key"    VARCHAR(80) NOT NULL,
  "period_start" TIMESTAMPTZ(6) NOT NULL,
  "period_end"   TIMESTAMPTZ(6) NOT NULL,
  "population"   INTEGER NOT NULL,
  "created_by"   UUID NOT NULL,
  "created_at"   TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  -- Two people pressing "start" at once cannot sample the same period twice.
  UNIQUE ("scope_key", "period_start")
);

-- No foreign key to clients on purpose: deleting a sampled record must not remove it from the sample.
CREATE TABLE IF NOT EXISTS "back_check_round_items" (
  "round_id"  UUID NOT NULL REFERENCES "back_check_rounds"("id") ON DELETE CASCADE,
  "client_id" UUID NOT NULL,
  "arm"       VARCHAR(6) NOT NULL CHECK ("arm" IN ('random','risk')),
  "outcome"   VARCHAR(20),
  PRIMARY KEY ("round_id", "client_id")
);
CREATE INDEX IF NOT EXISTS "back_check_round_items_client_idx" ON "back_check_round_items"("client_id");

ALTER TABLE "back_check_rounds" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "back_check_round_items" ENABLE ROW LEVEL SECURITY;

COMMIT;
