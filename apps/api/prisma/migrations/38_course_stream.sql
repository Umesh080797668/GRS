-- Training stream of a vocational course, for skills analytics. Apply before deploying the API.
ALTER TABLE "sda_vocational_courses" ADD COLUMN IF NOT EXISTS "vocational_stream" VARCHAR(50);
