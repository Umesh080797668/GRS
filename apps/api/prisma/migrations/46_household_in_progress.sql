-- A house with a person record is no longer "not started" (sync and web entry both insert here).
BEGIN;
CREATE OR REPLACE FUNCTION grs_mark_house_in_progress() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  UPDATE households SET visit_status = 'in_progress', updated_at = now()
   WHERE id = NEW.household_id AND visit_status = 'not_started';
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS grs_client_marks_house ON clients;
CREATE TRIGGER grs_client_marks_house AFTER INSERT ON clients
  FOR EACH ROW EXECUTE FUNCTION grs_mark_house_in_progress();
-- Existing houses.
UPDATE households h SET visit_status = 'in_progress', updated_at = now()
 WHERE h.visit_status = 'not_started'
   AND EXISTS (SELECT 1 FROM clients c WHERE c.household_id = h.id);
COMMIT;
