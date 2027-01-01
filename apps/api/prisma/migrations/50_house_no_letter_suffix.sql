-- "25A" and "25 A" now both normalise to "25/A"; bring stored keys into line.
-- A house whose new key is already taken in its GN division is left as it is:
-- it is an existing duplicate and needs a person to merge it.
BEGIN;

WITH candidates AS (
  SELECT id, gn_id,
         regexp_replace(
           regexp_replace(house_no_norm, '([0-9])([A-Z])', '\1/\2', 'g'),
           '(^|/)0+([0-9]+)(?=/|$)', '\1\2', 'g') AS new_norm,
         house_no_norm
  FROM households
  WHERE house_no_norm ~ '[0-9][A-Z]'
), safe AS (
  SELECT c.id, c.new_norm
  FROM candidates c
  WHERE c.new_norm <> c.house_no_norm
    AND NOT EXISTS (
      SELECT 1 FROM households h
      WHERE h.gn_id = c.gn_id AND h.id <> c.id AND h.house_no_norm = c.new_norm)
    AND (SELECT count(*) FROM candidates o
         WHERE o.gn_id = c.gn_id AND o.new_norm = c.new_norm) = 1
)
UPDATE households h
SET house_no_norm = s.new_norm, updated_at = now()
FROM safe s
WHERE h.id = s.id;

COMMIT;
