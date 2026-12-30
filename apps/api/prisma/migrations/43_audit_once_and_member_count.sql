-- Apply before deploying the API. Additive only.

-- A service that writes its own, fuller history entry sets grs.audit_by_service
-- for its transaction, so the trigger does not add a second one.
CREATE OR REPLACE FUNCTION app.fn_client_audit()
RETURNS TRIGGER AS $$
BEGIN
  IF current_setting('grs.audit_by_service', true) = '1' THEN
    RETURN NEW;
  END IF;
  INSERT INTO client_audit (id, client_id, changed_by, changed_at, before, after, reason)
  VALUES (
    gen_random_uuid(), NEW.id, COALESCE(NEW.updated_by, OLD.collected_by), NOW(),
    to_jsonb(OLD), to_jsonb(NEW), 'client_record_update'
  );
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Household member count from CSV imports.
ALTER TABLE "households" ADD COLUMN IF NOT EXISTS "num_members" INTEGER;
