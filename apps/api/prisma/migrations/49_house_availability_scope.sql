-- rpc_house_availability listed the houses of any GN to any active user. It now checks the caller's area.
BEGIN;

CREATE OR REPLACE FUNCTION public.rpc_house_availability(target_gn_id UUID)
RETURNS TABLE (
  house_no VARCHAR(50),
  serial_no INT,
  team_no INT,
  is_taken BOOLEAN
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, app
AS $$
#variable_conflict use_column
DECLARE
  me profiles;
  allowed boolean;
BEGIN
  me := app.me();
  IF me.id IS NULL THEN
    RAISE EXCEPTION 'Unauthorized: account inactive or invalid session' USING ERRCODE = '42501';
  END IF;

  allowed := me.role IN ('super_admin', 'admin', 'cg')
    OR EXISTS (
      SELECT 1
      FROM gn_divisions g
      JOIN divisional_secretariats d ON d.id = g.ds_id
      WHERE g.id = target_gn_id
        AND (
          (me.role = 'dc' AND d.district_id = me.district_id)
          OR (me.role = 'sda' AND g.ds_id = me.ds_id)
          OR (me.role IN ('cdc_secretary', 'team_member') AND (
            g.id = me.gn_id
            OR EXISTS (SELECT 1 FROM teams t WHERE t.id = me.team_id AND t.gn_id = g.id)
          ))
          OR (me.role = 'cdc_secretary' AND EXISTS (
            SELECT 1 FROM profile_assignments a
            WHERE a.profile_id = me.id AND a.gn_id = g.id AND a.valid_to IS NULL
          ))
        )
    );

  IF NOT COALESCE(allowed, false) THEN
    RAISE EXCEPTION 'Forbidden: GN division is outside your area' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    h.house_no,
    h.serial_no,
    t.team_no,
    (h.team_id IS NOT NULL) AS is_taken
  FROM households h
  LEFT JOIN teams t ON t.id = h.team_id
  WHERE h.gn_id = target_gn_id
    AND h.deleted_at IS NULL
  ORDER BY h.serial_no ASC;
END;
$$;

COMMIT;
