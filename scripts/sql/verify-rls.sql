-- =============================================================================
-- Database-level scope check (defense in depth, item "enforce scope in the database").
-- Proves that, once a request runs as role `authenticated` with the caller's id set
-- (see apps/api/src/prisma/rls-context.ts), PostgreSQL itself hides other districts'
-- rows even if application code forgot a WHERE clause.
--
-- Safe to run on a scratch database that has migrations 01-22 applied:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f scripts/sql/verify-rls.sql
-- Everything runs inside a transaction that is rolled back.
-- =============================================================================
BEGIN;

-- Supabase's auth.uid() reads this setting; mirror it when the schema is a plain stand-in.
CREATE SCHEMA IF NOT EXISTS auth;
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
  $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;

-- Supabase grants table privileges to `authenticated` by default; mirror that on a plain database.
GRANT USAGE ON SCHEMA public, app TO authenticated;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO authenticated;

INSERT INTO districts (id, name_si, name_ta, name_en) VALUES
  ('00000000-0000-0000-0000-0000000000a1', 'a', 'a', 'District A'),
  ('00000000-0000-0000-0000-0000000000b1', 'b', 'b', 'District B');
INSERT INTO divisional_secretariats (id, district_id, name_si, name_ta, name_en) VALUES
  ('00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000a1', 'a', 'a', 'DS A'),
  ('00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-0000000000b1', 'b', 'b', 'DS B');
INSERT INTO gn_divisions (id, ds_id, gn_number, gn_name) VALUES
  ('00000000-0000-0000-0000-0000000000a3', '00000000-0000-0000-0000-0000000000a2', '1', 'GN A'),
  ('00000000-0000-0000-0000-0000000000b3', '00000000-0000-0000-0000-0000000000b2', '1', 'GN B');

INSERT INTO profiles (id, user_code, password_hash, role, full_name, district_id) VALUES
  ('00000000-0000-0000-0000-0000000000d1', 'GRS9000000001', 'x', 'dc', 'DC of A', '00000000-0000-0000-0000-0000000000a1'),
  ('00000000-0000-0000-0000-0000000000d2', 'GRS9000000002', 'x', 'dc', 'DC of B', '00000000-0000-0000-0000-0000000000b1'),
  ('00000000-0000-0000-0000-0000000000d3', 'GRS9000000003', 'x', 'admin', 'National admin', NULL);

INSERT INTO households (id, gn_id, district_id, ds_id, serial_no, house_no, house_no_norm, house_leader_name, created_by) VALUES
  ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000a3', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a2', 1, '1', '1', 'Leader A', '00000000-0000-0000-0000-0000000000d3'),
  ('00000000-0000-0000-0000-0000000000e2', '00000000-0000-0000-0000-0000000000b3', '00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000b2', 1, '1', '1', 'Leader B', '00000000-0000-0000-0000-0000000000d3');


-- SDA data: DS A and a second DS A2 in district A, DS B in district B, one school each
INSERT INTO divisional_secretariats (id, district_id, name_si, name_ta, name_en) VALUES
  ('00000000-0000-0000-0000-0000000000a9', '00000000-0000-0000-0000-0000000000a1', 'a2', 'a2', 'DS A2');
INSERT INTO profiles (id, user_code, password_hash, role, full_name, district_id, ds_id) VALUES
  ('00000000-0000-0000-0000-0000000000d4', 'GRS9000000004', 'x', 'sda', 'SDA of DS A', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a2');
INSERT INTO sda_schools (id, ds_id, school_type, name, medium) VALUES
  ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000a2', 'government', 'School in DS A', 'sinhala'),
  ('00000000-0000-0000-0000-0000000000f2', '00000000-0000-0000-0000-0000000000a9', 'government', 'School in DS A2', 'sinhala'),
  ('00000000-0000-0000-0000-0000000000f3', '00000000-0000-0000-0000-0000000000b2', 'government', 'School in DS B', 'sinhala');

CREATE TEMP TABLE rls_results (who text, visible int);
GRANT ALL ON rls_results TO authenticated;

-- DC of district A: sees only district A
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000d1', true);
INSERT INTO rls_results SELECT 'dc_a', count(*) FROM households;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000d2', true);
INSERT INTO rls_results SELECT 'dc_b', count(*) FROM households;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000d3', true);
INSERT INTO rls_results SELECT 'admin', count(*) FROM households;
-- Nobody signed in: sees nothing
SELECT set_config('request.jwt.claim.sub', '', true);
INSERT INTO rls_results SELECT 'anonymous', count(*) FROM households;

-- SDA tables (migrations 13 and 22)
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000d4', true);
INSERT INTO rls_results SELECT 'sda_own_ds_schools', count(*) FROM sda_schools;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000d1', true);
INSERT INTO rls_results SELECT 'dc_a_schools', count(*) FROM sda_schools;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000d2', true);
INSERT INTO rls_results SELECT 'dc_b_schools', count(*) FROM sda_schools;
SELECT set_config('request.jwt.claim.sub', '', true);
INSERT INTO rls_results SELECT 'anonymous_schools', count(*) FROM sda_schools;
RESET ROLE;

SELECT * FROM rls_results ORDER BY who;

DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT * FROM rls_results LOOP
    IF (r.who = 'dc_a' AND r.visible <> 1) OR (r.who = 'dc_b' AND r.visible <> 1)
       OR (r.who = 'admin' AND r.visible <> 2) OR (r.who = 'anonymous' AND r.visible <> 0)
       OR (r.who = 'sda_own_ds_schools' AND r.visible <> 1)   -- SDA: only their own DS
       OR (r.who = 'dc_a_schools' AND r.visible <> 2)         -- DC: every DS of their district
       OR (r.who = 'dc_b_schools' AND r.visible <> 1)
       OR (r.who = 'anonymous_schools' AND r.visible <> 0) THEN
      RAISE EXCEPTION 'RLS isolation failed for %: sees % households', r.who, r.visible;
    END IF;
  END LOOP;
  RAISE NOTICE 'RLS isolation verified: households and SDA data are limited to the caller''s area.';
END $$;

ROLLBACK;
