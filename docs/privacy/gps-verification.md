# GPS verification (Decision D15)

**Purpose:** choose which records a supervisor back-checks. Nothing else.

## Rules
- One fix when a record is created. No tracking and no background location. Saving works without it.
- A reason on the list is not a finding. Poor signal, indoor capture, flats and shared compounds all cause honest flags.
- No per-agent score or count, automatic status change or block. Records (not agents) are ranked for review;
  see `docs/record-risk-ranking.md`.
- At least 30% of each selection is random. Flagged picks are taken one collector at a time.
- Coordinates are never returned by any endpoint or export. The back-check list does not name the collector.
- A back-check result changes nothing on the record or any account.
- Agents and supervisors should be told this before the feature is switched on.

## Selection reasons
| Reason | Rule |
| --- | --- |
| `no_location` | Permission refused or no fix |
| `low_accuracy` | Accuracy worse than 100 m |
| `mock_location` | Android reports a mock provider |
| `far_from_household` | More than 200 m from every other fix for that house |
| `shared_spot` | 5 or more houses by one collector within 30 m |

Thresholds are untested starting values (`apps/api/src/back-checks/selection.ts`). Tune them after the pilot.
Records with no location row (web entry, older app) are not flagged.

## Data
`client_locations` is deleted with its record and purged after 180 days (`grs_purge_client_locations()`; scheduled
by migration 28 only where `pg_cron` is already enabled). On the phone it sits in the encrypted database.

## Before rollout (owner)
- Confirm the household consent wording and privacy notice cover location. `consent.v1` was not changed.
- Have native speakers review the new Sinhala and Tamil strings.

## Deploy order
1. Apply `28_gps_back_checks.sql`. 2. Deploy API. 3. Deploy dashboard. 4. Release the mobile app.
