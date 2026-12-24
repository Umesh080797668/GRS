#!/usr/bin/env bash
# Creates a throw-away PostgreSQL database with every GRS migration applied, for the real-database test suites
# (`pnpm --filter api test:real-db`).
#
# Needs a PostgreSQL server that has the pg_cron extension available (Supabase's image does, or install
# postgresql-<ver>-cron and add `shared_preload_libraries = 'pg_cron'`). Supabase roles and `auth.uid()` are emulated.
#
#   PGHOST=127.0.0.1 PGUSER=postgres PGPASSWORD=postgres scripts/local-test-db.sh [dbname]
#
# Then:  DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:5432/<dbname> DIRECT_URL=$DATABASE_URL pnpm --filter api test:real-db
# Run it again to get a clean database: the real-database suites leave rows behind by design (e.g. other suites insert
# placeholder password hashes, which the "zero plaintext credentials" audit test then flags).
set -euo pipefail

DB="${1:-grs_test}"
export PGHOST="${PGHOST:-127.0.0.1}" PGPORT="${PGPORT:-5432}" PGUSER="${PGUSER:-postgres}"
: "${PGPASSWORD:?set PGPASSWORD}"
here="$(cd "$(dirname "$0")/.." && pwd)"
mig="$here/apps/api/prisma/migrations"

psql -d postgres -q -v ON_ERROR_STOP=1 \
  -c "DROP DATABASE IF EXISTS \"$DB\" WITH (FORCE);" -c "CREATE DATABASE \"$DB\";"

P=(psql -d "$DB" -q -v ON_ERROR_STOP=1)

# Supabase-style roles (ignore "already exists" when re-running against a shared server)
psql -d postgres -q -c "DO \$\$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role NOLOGIN BYPASSRLS; END IF;
END \$\$;"

"${P[@]}" -c "CREATE EXTENSION IF NOT EXISTS pgcrypto; CREATE EXTENSION IF NOT EXISTS pg_trgm; CREATE EXTENSION IF NOT EXISTS btree_gin;"
"${P[@]}" -c "CREATE SCHEMA IF NOT EXISTS auth;
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS \$f\$
  SELECT nullif(coalesce(current_setting('request.jwt.claim.sub', true),
         (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid \$f\$;
GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;"

# Supabase grants table privileges to these roles by default and relies on RLS to filter rows. Without this the
# RLS suites fail with "permission denied" instead of exercising the policies.
"${P[@]}" -c "GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON FUNCTIONS TO anon, authenticated, service_role;"

for f in $(ls "$mig"/*.sql | sort); do
  echo "applying $(basename "$f")"
  "${P[@]}" -f "$f"
done
echo "OK: database '$DB' is ready"
