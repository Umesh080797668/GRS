-- =============================================================================
-- GRS Database Migration 22: row-level security for the SDA tables covers DC users
--   Migration 13 allowed only `sda` (own DS) and `super_admin`. District
--   Coordinators (`dc`) also read SDA data, for every DS of their district, so the
--   database-level second layer (RLS_SCOPE_ENABLED) would have hidden everything from
--   them. The API's own scope check (requireSdaDs + DcDsGuard) is unchanged.
--   It also fixes a latent bug in migration 13: `app.me() IS NOT NULL` is a ROW test that is
--   true only when every profile column is non-null, so those policies never matched anyone.
--   The identity check is now `app.current_user_id() IS NOT NULL`.
--   Policy changes only: no table or data change.
-- =============================================================================
BEGIN;

-- Every policy written as `app.me() IS NOT NULL` was always false: IS NOT NULL on a row value
-- is true only when ALL of its columns are non-null, and a profile row always has nullable
-- columns. That silently hid reference data (districts, DS, GN...) and the SDA tables from
-- the database-level second layer. Rewrite those policies to the intended identity test.
DO $$
DECLARE p record; new_using text; new_check text;
BEGIN
  FOR p IN
    SELECT polname, polrelid::regclass AS tbl,
           pg_get_expr(polqual, polrelid) AS using_expr,
           pg_get_expr(polwithcheck, polrelid) AS check_expr
    FROM pg_policy
    WHERE pg_get_expr(polqual, polrelid) LIKE '%app.me() IS NOT NULL%'
       OR pg_get_expr(polwithcheck, polrelid) LIKE '%app.me() IS NOT NULL%'
  LOOP
    new_using := replace(p.using_expr, 'app.me() IS NOT NULL', 'app.current_user_id() IS NOT NULL');
    new_check := replace(p.check_expr, 'app.me() IS NOT NULL', 'app.current_user_id() IS NOT NULL');
    IF p.using_expr IS NOT NULL AND p.check_expr IS NOT NULL THEN
      EXECUTE format('ALTER POLICY %I ON %s USING (%s) WITH CHECK (%s)', p.polname, p.tbl, new_using, new_check);
    ELSIF p.using_expr IS NOT NULL THEN
      EXECUTE format('ALTER POLICY %I ON %s USING (%s)', p.polname, p.tbl, new_using);
    ELSE
      EXECUTE format('ALTER POLICY %I ON %s WITH CHECK (%s)', p.polname, p.tbl, new_check);
    END IF;
  END LOOP;
END $$;

DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['sda_ds_profiles','sda_schools','sda_plan_entries','sda_programme_entries','sda_vocational_institutes']
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS "SDA read own DS" ON %I', t);
    EXECUTE format($p$CREATE POLICY "SDA read own DS" ON %I FOR SELECT TO authenticated
      USING (app.current_user_id() IS NOT NULL AND (
        app.current_user_role() = 'super_admin'
        OR (app.current_user_role() = 'sda' AND ds_id = app.current_ds_id())
        OR (app.current_user_role() = 'dc' AND ds_id IN (
              SELECT d.id FROM divisional_secretariats d WHERE d.district_id = app.current_district_id()))
      ))$p$, t);
  END LOOP;
END $$;

DROP POLICY IF EXISTS "SDA read own DS" ON sda_vocational_courses;
CREATE POLICY "SDA read own DS" ON sda_vocational_courses FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM sda_vocational_institutes i
    WHERE i.id = sda_vocational_courses.institute_id
      AND app.current_user_id() IS NOT NULL
      AND (
        app.current_user_role() = 'super_admin'
        OR (app.current_user_role() = 'sda' AND i.ds_id = app.current_ds_id())
        OR (app.current_user_role() = 'dc' AND i.ds_id IN (
              SELECT d.id FROM divisional_secretariats d WHERE d.district_id = app.current_district_id()))
      )
  ));

COMMIT;
