#!/usr/bin/env bash
# Creates (or rebuilds) the training schema inside the live database, as a copy of the live STRUCTURE only.
# No live row is read or changed. Run once, and again after every migration.
#
#   DIRECT_URL=<owner connection> TRAINING_DB_PASSWORD=<new password> scripts/setup-training-schema.sh
#
# Afterwards fill it with practice data: pnpm --filter api training:reset
# Needs psql and pg_dump no older than the server. See docs/runbooks/training-mode.md.
set -euo pipefail
: "${DIRECT_URL:?set DIRECT_URL}" "${TRAINING_DB_PASSWORD:?set TRAINING_DB_PASSWORD}"
url="${DIRECT_URL%%\?*}" # Prisma-only options are not understood by psql
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

# Objects that belong to extensions stay where they are; every other "public." name moves to "training.".
keep="$(psql "$url" -XAtq -v ON_ERROR_STOP=1 -c "
  SELECT string_agg(DISTINCT name, '|') FROM (
    SELECT p.proname AS name FROM pg_depend d JOIN pg_proc p ON p.oid = d.objid
     WHERE d.deptype = 'e' AND p.pronamespace = 'public'::regnamespace
    UNION SELECT o.opcname FROM pg_depend d JOIN pg_opclass o ON o.oid = d.objid
     WHERE d.deptype = 'e' AND o.opcnamespace = 'public'::regnamespace
    UNION SELECT t.typname FROM pg_depend d JOIN pg_type t ON t.oid = d.objid
     WHERE d.deptype = 'e' AND t.typnamespace = 'public'::regnamespace) x")"

pg_dump "$url" --schema-only --no-owner --no-privileges --no-publications -n public -n app >"$work/dump.sql"

# Row-level-security policies are left out: the training role can only ever see practice data.
awk '/^CREATE POLICY /{skip=1} skip{if (/;$/) skip=0; next}
     /ROW LEVEL SECURITY;$/ || /^(CREATE|ALTER) SCHEMA / || /^COMMENT ON (SCHEMA|EXTENSION)/ {next} {print}' "$work/dump.sql" |
  sed -E "${keep:+s/\\bpublic\\.($keep)\\b/__ext__.\\1/g;}
    s/\\bpublic\\./training./g; s/__ext__\\./public./g; s/\\bapp\\.([a-z_]+)\\(/app_training.\\1(/g
    /search_path/{s/'public'/'training'/g; s/'app'/'app_training'/g; s/= public, app/= training, app_training, public/; s/'app_training'\$/'app_training', 'public'/}" \
    >"$work/training.sql"

psql "$url" -Xq -v ON_ERROR_STOP=1 -v pw="$TRAINING_DB_PASSWORD" --single-transaction <<SQL
SELECT 'CREATE ROLE grs_training LOGIN' WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'grs_training') \gexec
ALTER ROLE grs_training LOGIN PASSWORD :'pw';
GRANT grs_training TO CURRENT_USER;
DROP SCHEMA IF EXISTS training, app_training CASCADE;
CREATE SCHEMA training AUTHORIZATION grs_training;
CREATE SCHEMA app_training AUTHORIZATION grs_training;
SELECT format('GRANT USAGE ON SCHEMA %I TO grs_training', nspname) FROM pg_namespace WHERE nspname = 'extensions' \gexec

-- Live functions that run with their owner's rights must not be callable by everyone (and so by this role).
DO \$\$
DECLARE f record; r text;
BEGIN
  FOR f IN SELECT p.oid::regprocedure AS sig FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
            WHERE n.nspname = 'public' AND p.prosecdef
              AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = p.oid AND d.deptype = 'e')
  LOOP
    FOR r IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated', 'service_role')
             AND has_function_privilege(rolname, f.sig::oid, 'EXECUTE')
    LOOP EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO %I', f.sig, r); END LOOP;
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC', f.sig);
  END LOOP;
END \$\$;

-- Created as the training role, so it owns every object and the reset needs no other login.
SET ROLE grs_training;
\i $work/training.sql
RESET ROLE;
ALTER ROLE grs_training SET search_path = training, app_training, extensions, public;
SQL
echo "Training schema ready. Next: pnpm --filter api training:reset"
