-- Schedules the 400-day action log retention defined in 23_user_action_log.sql.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.schedule('grs-action-log-retention', '15 3 * * *', 'SELECT grs_run_action_log_retention()');
  END IF;
END $$;
