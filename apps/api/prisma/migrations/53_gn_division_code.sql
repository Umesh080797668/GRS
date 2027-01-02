-- GIS map (roadmap 8): the boundary outline a GN division is drawn as. Holds the Survey Department
-- GN code, or "District/DS/GN" while the bundled boundary files carry no codes. Never a coordinate (D19).
BEGIN;

ALTER TABLE gn_divisions ADD COLUMN IF NOT EXISTS gn_code VARCHAR(320);

-- One outline can belong to only one GN division.
CREATE UNIQUE INDEX IF NOT EXISTS gn_divisions_gn_code_unique
  ON gn_divisions (gn_code) WHERE gn_code IS NOT NULL;

COMMIT;
