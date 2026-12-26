-- Deadline per GN area, used to forecast missed targets. Apply before deploying the API. Additive only.
BEGIN;

CREATE TABLE IF NOT EXISTS "gn_targets" (
  "gn_id"      UUID PRIMARY KEY REFERENCES "gn_divisions"("id") ON DELETE CASCADE,
  "deadline"   DATE NOT NULL,
  "set_by"     UUID NOT NULL,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now()
);

-- RLS on with no policies: only the API can read or write.
ALTER TABLE "gn_targets" ENABLE ROW LEVEL SECURITY;

COMMIT;
