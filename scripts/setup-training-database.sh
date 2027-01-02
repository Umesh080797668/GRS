#!/usr/bin/env bash
# Builds or updates ONE training environment's database: applies every migration not yet applied and marks the
# database as that environment. Run it for a new environment, and again after adding a migration.
#
#   TRAINING_SETUP_URL=<owner connection of the TRAINING database> scripts/setup-training-database.sh <environment>
#
# Afterwards fill it with practice data: pnpm --filter api training:reset <environment>
# It refuses a database that already holds accounts and is not marked for this environment, such as production.
set -euo pipefail
name="${1:?usage: setup-training-database.sh <environment>}"
: "${TRAINING_SETUP_URL:?set TRAINING_SETUP_URL}"
[[ "$name" =~ ^[a-z0-9][a-z0-9-]{0,30}$ ]] || { echo "Use lower-case letters, digits and hyphens" >&2; exit 1; }
url="${TRAINING_SETUP_URL%%\?*}" # Prisma-only options are not understood by psql
mig="$(cd "$(dirname "$0")/.." && pwd)/apps/api/prisma/migrations"
export PGOPTIONS="${PGOPTIONS:-} -c client_min_messages=warning"
P=(psql "$url" -X -q -v ON_ERROR_STOP=1)
ask() { "${P[@]}" -At -c "$1"; }

# Safety: decide what this database is before changing anything in it.
marker=""
if [[ -n "$(ask "SELECT to_regclass('public.app_settings')")" ]]; then
  marker="$(ask "SELECT value #>> '{}' FROM app_settings WHERE key = 'environment'")"
fi
if [[ "$marker" != "training:$name" ]]; then
  if [[ -n "$marker" ]]; then
    echo "Refusing: this database belongs to ${marker}" >&2
    exit 1
  fi
  if [[ -n "$(ask "SELECT to_regclass('public.profiles')")" && "$(ask "SELECT count(*) FROM profiles")" != 0 ]]; then
    echo "Refusing: this database already holds accounts. It may be production." >&2
    exit 1
  fi
fi

# What a Supabase project provides and a plain PostgreSQL server does not. Existing objects are left alone.
"${P[@]}" <<'SQL'
DO $$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN EXECUTE format('CREATE ROLE %I NOLOGIN', r); END IF;
  END LOOP;
  IF to_regprocedure('auth.uid()') IS NULL THEN
    CREATE SCHEMA IF NOT EXISTS auth;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $f$
      SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $f$;
    GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
    -- Supabase grants these by default and lets row-level security filter the rows.
    GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO anon, authenticated, service_role;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON FUNCTIONS TO anon, authenticated, service_role;
  END IF;
END $$;
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS btree_gin;
CREATE TABLE IF NOT EXISTS public.training_migrations (name text PRIMARY KEY);
ALTER TABLE public.training_migrations ENABLE ROW LEVEL SECURITY;
SQL

for f in $(ls "$mig"/*.sql | sort); do
  file="$(basename "$f")"
  [[ -n "$(ask "SELECT 1 FROM training_migrations WHERE name = '$file'")" ]] && continue
  echo "applying $file"
  "${P[@]}" -f "$f"
  "${P[@]}" -c "INSERT INTO training_migrations (name) VALUES ('$file')"
done

"${P[@]}" -c "INSERT INTO app_settings (key, value, updated_at) VALUES ('environment', to_jsonb('training:$name'::text), now())
  ON CONFLICT (key) DO NOTHING"
echo "Training database '$name' is ready. Next: pnpm --filter api training:reset $name"
