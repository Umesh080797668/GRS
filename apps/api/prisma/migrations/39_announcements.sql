-- Area-targeted corrections. Apply before deploying the API.
CREATE TABLE IF NOT EXISTS "announcements" (
  "id"         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "ds_id"      UUID NOT NULL REFERENCES "divisional_secretariats"("id") ON DELETE CASCADE,
  "gn_id"      UUID REFERENCES "gn_divisions"("id") ON DELETE CASCADE,
  "title"      VARCHAR(120) NOT NULL,
  "body"       VARCHAR(1000) NOT NULL,
  "created_by" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  "expires_at" TIMESTAMPTZ(6) NOT NULL
);
CREATE INDEX IF NOT EXISTS "announcements_ds_idx" ON "announcements" ("ds_id", "expires_at");
ALTER TABLE "announcements" ENABLE ROW LEVEL SECURITY;
CREATE TABLE IF NOT EXISTS "announcement_reads" (
  "announcement_id" UUID NOT NULL REFERENCES "announcements"("id") ON DELETE CASCADE,
  "user_id"         UUID NOT NULL,
  "read_at"         TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  PRIMARY KEY ("announcement_id", "user_id")
);
ALTER TABLE "announcement_reads" ENABLE ROW LEVEL SECURITY;
