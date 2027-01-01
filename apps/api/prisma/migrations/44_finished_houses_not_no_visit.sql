-- A finished house with no recorded visit is not unfinished work.
-- Apply after 43. Safe to run again.
BEGIN;

CREATE OR REPLACE VIEW household_coverage_rows AS
SELECT h.id, h.gn_id, h.ds_id, h.district_id, h.team_id, h.created_by, h.deleted_at,
  1 AS households,
  (s.household_id IS NULL AND h.visit_status IS DISTINCT FROM 'completed')::int AS no_visit,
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

REFRESH MATERIALIZED VIEW household_coverage_national;

COMMIT;
