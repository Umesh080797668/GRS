-- =============================================================================
-- GRS Database Migration 15: access_log
--   Records who viewed personal records in bulk (PDPA accountability).
--   Changes are already covered by client_audit, exports by export_jobs.
-- =============================================================================
CREATE TABLE IF NOT EXISTS "access_log" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "role" VARCHAR(30) NOT NULL,
    "route" VARCHAR(100) NOT NULL,
    "filters" JSONB NOT NULL,
    "counts" JSONB NOT NULL,
    "at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "access_log_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "access_log_user_id_at_idx" ON "access_log"("user_id", "at");
CREATE INDEX IF NOT EXISTS "access_log_at_idx" ON "access_log"("at");

-- RLS on with no policies: only the API can read or write.
ALTER TABLE "access_log" ENABLE ROW LEVEL SECURITY;
