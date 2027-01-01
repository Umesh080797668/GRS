-- Migration 45: the older purge job deleted refresh tokens after 7 days; the retention policy says 30.
CREATE OR REPLACE FUNCTION public.purge_expired_data()
RETURNS jsonb AS $$
DECLARE
  deleted_tokens integer;
  deleted_limits integer;
  deleted_codes integer;
  deleted_staging integer;
  deleted_batches integer;
BEGIN
  -- 1. Purge expired and revoked refresh tokens older than 30 days
  WITH deleted AS (
    DELETE FROM "refresh_tokens"
    WHERE "expires_at" < CURRENT_TIMESTAMP - INTERVAL '30 days'
       OR ("revoked_at" IS NOT NULL AND "revoked_at" < CURRENT_TIMESTAMP - INTERVAL '30 days')
    RETURNING id
  )
  SELECT COUNT(*) INTO deleted_tokens FROM deleted;

  -- 2. Purge rate limit windows older than 1 day
  WITH deleted AS (
    DELETE FROM "rate_limits"
    WHERE "window_start" < CURRENT_TIMESTAMP - INTERVAL '1 day'
    RETURNING id
  )
  SELECT COUNT(*) INTO deleted_limits FROM deleted;

  -- 3. Purge expired email verification codes older than 1 day
  WITH deleted AS (
    DELETE FROM "email_codes"
    WHERE "expires_at" < CURRENT_TIMESTAMP - INTERVAL '1 day'
    RETURNING id
  )
  SELECT COUNT(*) INTO deleted_codes FROM deleted;

  -- 4. Purge committed/stale import staging rows older than 7 days
  WITH deleted AS (
    DELETE FROM "import_staging"
    WHERE "created_at" < CURRENT_TIMESTAMP - INTERVAL '7 days'
    RETURNING id
  )
  SELECT COUNT(*) INTO deleted_staging FROM deleted;

  -- 5. Purge expired or uncommitted preview import batches older than retention
  WITH deleted AS (
    DELETE FROM "import_batches"
    WHERE ("status" = 'expired' AND "imported_at" < CURRENT_TIMESTAMP - INTERVAL '7 days')
       OR ("status" = 'previewed' AND "imported_at" < CURRENT_TIMESTAMP - INTERVAL '2 days')
    RETURNING id
  )
  SELECT COUNT(*) INTO deleted_batches FROM deleted;

  RETURN jsonb_build_object(
    'deleted_tokens', deleted_tokens,
    'deleted_limits', deleted_limits,
    'deleted_codes', deleted_codes,
    'deleted_staging', deleted_staging,
    'deleted_batches', deleted_batches,
    'purged_at', CURRENT_TIMESTAMP
  );
END;
$$ LANGUAGE plpgsql;

