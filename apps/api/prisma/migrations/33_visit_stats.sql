-- One summary row per visited house, kept by a trigger, so national coverage never re-reads the visit history.
-- Apply after 32. Safe to run again: it rebuilds the summary from the visits.
BEGIN;

CREATE TABLE IF NOT EXISTS "household_visit_stats" (
  "household_id"     UUID PRIMARY KEY REFERENCES "households"("id") ON DELETE CASCADE,
  "last_outcome"     VARCHAR(20) NOT NULL,
  "missed_count"     INTEGER,
  "missed_reason"    VARCHAR(20),
  "day_attempts"     INTEGER NOT NULL,
  "day_answered"     INTEGER NOT NULL,
  "evening_attempts" INTEGER NOT NULL,
  "evening_answered" INTEGER NOT NULL,
  "weekend_attempts" INTEGER NOT NULL,
  "weekend_answered" INTEGER NOT NULL
);
ALTER TABLE "household_visit_stats" ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION grs_refresh_visit_stats(ids uuid[]) RETURNS void
LANGUAGE sql AS $$
  INSERT INTO household_visit_stats
  SELECT household_id,
    (array_agg(outcome ORDER BY visited_at DESC, id))[1],
    (array_agg(missed_count ORDER BY visited_at DESC, id))[1],
    (array_agg(missed_reason ORDER BY visited_at DESC, id))[1],
    count(*) FILTER (WHERE slot = 'd'),
    count(*) FILTER (WHERE slot = 'd' AND outcome <> 'nobody_home'),
    count(*) FILTER (WHERE slot = 'e'),
    count(*) FILTER (WHERE slot = 'e' AND outcome <> 'nobody_home'),
    count(*) FILTER (WHERE slot = 'w'),
    count(*) FILTER (WHERE slot = 'w' AND outcome <> 'nobody_home')
  FROM (
    -- Sri Lanka time; evening starts at 17:00. An empty house says nothing about when people are home.
    SELECT v.*, CASE
      WHEN v.outcome = 'vacant' THEN NULL
      WHEN extract(isodow FROM v.visited_at AT TIME ZONE 'Asia/Colombo') >= 6 THEN 'w'
      WHEN extract(hour FROM v.visited_at AT TIME ZONE 'Asia/Colombo') >= 17 THEN 'e'
      ELSE 'd' END AS slot
    FROM household_visits v
    WHERE v.household_id = ANY(ids)
  ) x
  GROUP BY household_id
  ON CONFLICT (household_id) DO UPDATE SET
    last_outcome = excluded.last_outcome,
    missed_count = excluded.missed_count,
    missed_reason = excluded.missed_reason,
    day_attempts = excluded.day_attempts,
    day_answered = excluded.day_answered,
    evening_attempts = excluded.evening_attempts,
    evening_answered = excluded.evening_answered,
    weekend_attempts = excluded.weekend_attempts,
    weekend_answered = excluded.weekend_answered
$$;

CREATE OR REPLACE FUNCTION grs_visit_stats_trigger() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE ids uuid[];
BEGIN
  SELECT array_agg(DISTINCT household_id ORDER BY household_id) INTO ids FROM new_visits;
  IF ids IS NULL THEN RETURN NULL; END IF;
  -- Two phones saving the same house at once take turns, so neither visit is left out.
  PERFORM pg_advisory_xact_lock(hashtextextended(id::text, 0)) FROM unnest(ids) AS id;
  PERFORM grs_refresh_visit_stats(ids);
  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS household_visits_stats ON household_visits;
CREATE TRIGGER household_visits_stats AFTER INSERT ON household_visits
  REFERENCING NEW TABLE AS new_visits
  FOR EACH STATEMENT EXECUTE FUNCTION grs_visit_stats_trigger();

SELECT grs_refresh_visit_stats(ARRAY(SELECT DISTINCT household_id FROM household_visits));

CREATE INDEX IF NOT EXISTS "back_checks_returned_idx" ON "back_checks"("checked_at")
  WHERE "outcome" = 'needs_correction';

-- One row of countable columns per house. Both the live query and the national rollup add these up.
CREATE OR REPLACE VIEW household_coverage_rows AS
SELECT h.id, h.gn_id, h.ds_id, h.district_id, h.team_id, h.created_by, h.deleted_at,
  1 AS households,
  (s.household_id IS NULL)::int AS no_visit,
  coalesce((s.last_outcome = 'interviewed')::int, 0) AS interviewed,
  coalesce((s.last_outcome = 'partly')::int, 0) AS partly,
  coalesce((s.last_outcome = 'nobody_home')::int, 0) AS nobody_home,
  coalesce((s.last_outcome = 'refused')::int, 0) AS refused,
  coalesce((s.last_outcome = 'vacant')::int, 0) AS vacant,
  coalesce((s.last_outcome IN ('partly','nobody_home') AND s.day_attempts > 0
    AND s.evening_attempts = 0 AND s.weekend_attempts = 0)::int, 0) AS only_day,
  coalesce(s.day_attempts, 0) AS day_attempts, coalesce(s.day_answered, 0) AS day_answered,
  coalesce(s.evening_attempts, 0) AS evening_attempts, coalesce(s.evening_answered, 0) AS evening_answered,
  coalesce(s.weekend_attempts, 0) AS weekend_attempts, coalesce(s.weekend_answered, 0) AS weekend_answered,
  CASE WHEN s.last_outcome = 'partly' AND coalesce(s.missed_reason, 'other') = 'at_work' THEN coalesce(s.missed_count, 1) ELSE 0 END AS at_work,
  CASE WHEN s.last_outcome = 'partly' AND coalesce(s.missed_reason, 'other') = 'studying' THEN coalesce(s.missed_count, 1) ELSE 0 END AS studying,
  CASE WHEN s.last_outcome = 'partly' AND coalesce(s.missed_reason, 'other') = 'away' THEN coalesce(s.missed_count, 1) ELSE 0 END AS away,
  CASE WHEN s.last_outcome = 'partly' AND coalesce(s.missed_reason, 'other') = 'other' THEN coalesce(s.missed_count, 1) ELSE 0 END AS other
FROM households h
LEFT JOIN household_visit_stats s ON s.household_id = h.id;

-- The whole country, added up ahead of time. Refreshed every 10 minutes.
DROP MATERIALIZED VIEW IF EXISTS household_coverage_national;
CREATE MATERIALIZED VIEW household_coverage_national AS
SELECT gn_id,
  sum(households)::int AS households,
  sum(no_visit)::int AS no_visit,
  sum(interviewed)::int AS interviewed,
  sum(partly)::int AS partly,
  sum(nobody_home)::int AS nobody_home,
  sum(refused)::int AS refused,
  sum(vacant)::int AS vacant,
  sum(only_day)::int AS only_day,
  sum(day_attempts)::int AS day_attempts,
  sum(day_answered)::int AS day_answered,
  sum(evening_attempts)::int AS evening_attempts,
  sum(evening_answered)::int AS evening_answered,
  sum(weekend_attempts)::int AS weekend_attempts,
  sum(weekend_answered)::int AS weekend_answered,
  sum(at_work)::int AS at_work,
  sum(studying)::int AS studying,
  sum(away)::int AS away,
  sum(other)::int AS other,
  now() AS as_of
FROM household_coverage_rows
WHERE deleted_at IS NULL
GROUP BY gn_id;
CREATE UNIQUE INDEX household_coverage_national_gn ON household_coverage_national(gn_id);

-- Views skip row security, so only the API's own database role may read these.
REVOKE ALL ON household_coverage_rows, household_coverage_national FROM PUBLIC;
DO $$ DECLARE r text; BEGIN
  FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON household_coverage_rows, household_coverage_national FROM %I', r);
    END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.schedule('grs-coverage-refresh', '*/10 * * * *',
      'REFRESH MATERIALIZED VIEW CONCURRENTLY household_coverage_national');
  END IF;
END $$;

COMMIT;
