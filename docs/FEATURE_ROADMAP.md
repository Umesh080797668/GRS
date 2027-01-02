# GRS Feature Roadmap

Status as of 2 January 2027. Features 6 and 9 were assessed by reading the code at commit `65d7fe6`; feature 7 was added after it.

## Status at a glance

| # | Feature | Status |
|---|---|---|
| 6 | Feature flags | Implemented |
| 9 | Scheduled reports and alerts | Implemented |
| 7 | Sandbox mode | Implemented (needs deployment) |
| 8 | GIS map | Implemented (needs official GN codes) |
| 1 | Export approval and watermark | Pending (export jobs exist) |
| 2 | Back-check sampling | Pending (mostly built) |
| 3 | Anomaly engine | Pending (risk rules exist) |
| 5 | Device fleet health | Pending (heartbeat and diagnostics exist) |
| 10 | Helpdesk | Pending (share-sheet problem report exists) |
| 4 | Enumerator dashboard | Pending |
| 11 | Retention and legal hold | Pending (erase and anonymise exist) |
| 12 | API keys and webhooks | Pending |

Pending features are listed below in build order.

## Settled decisions

Full wording is in `DECISIONS.md`.

- **D18:** no per-officer rates or ranking; rates are by GN division.
- **D19:** GPS only selects back-checks; no map points or stored household location.
- **D20:** approval triggers every export; nothing runs at request time.
- **D21:** back-checks sample 5% of households monthly, with an independent assignee.

## Working assumptions

- Enumerator = `team_member`, supervisor = `cdc_secretary`, DS = `sda`, district = `dc`.
- `maintenance.interceptor.ts` runs due jobs after incoming requests. Anything that must run with no traffic needs an external cron.

## Steps for every pending feature

- Create a branch `feat/<name>`.
- Add a numbered SQL file in `apps/api/prisma/migrations` (next free is 54), update `schema.prisma`, and add RLS policies for new tables.
- Build API, then dashboard, then mobile.
- Write tests, including wrong-role and wrong-area cases.
- Update `ROLE_ENDPOINT_MATRIX.md`, `traceability.csv`, OpenAPI types, `en`/`si`/`ta` strings and `CHANGELOG.md`.
- Run `pnpm ci:local`.

---

# Implemented

## 6. Feature flags
- Export, import and per-form flags with a required reason (`config/feature.guard.ts`, `update-feature.dto.ts`).
- Dashboard controls in `FeatureFlagsCard.tsx`; export and import buttons hide when off.

## 9. Scheduled reports and alerts
- Daily totals to `sda` and `dc` users, and a sync-rejection alert with a 6-hour cooldown (`jobs/daily-report.service.ts`).
- Off unless `DAILY_REPORTS_ENABLED=true`. Threshold: `SYNC_ALERT_THRESHOLD` (default 20).

## 7. Sandbox mode
- `APP_ENV=training` (`common/env/`): database marker checked at startup, no real email, tokens separate from production.
- Seed and reset (`pnpm --filter api training:reset`), run nightly by `.github/workflows/training-reset.yml`.
- Training Android build (own application ID, banner, no self-update) and a training dashboard with a banner.
- Still to do by the operator: create the second database and deployments. Steps are in `runbooks/training-mode.md`.

## 8. GIS map
- Dashboard page **Coverage map** (`/gis-map`): district, DS and GN drill-down, within the caller's area. Team members have no access.
- `GET /v1/stats/coverage-map` returns counts only, never coordinates (D19).
- Coverage is finished households (interviewed, refused or vacant) over listed households. A `GnTarget` date that has passed marks an unfinished division as past deadline. `GnTarget` holds a date only, no household count.
- Unsurveyed (no house finished) and unmatched outlines are styled apart; GN divisions with no outline are listed.
- `gn_divisions.gn_code` (migration 53) is matched first, then the name. Super Admin and Admin link an outline by hand on the map.
- Still to do by the operator:
  - Apply migration 53.
  - Ask the Survey Department for current official GN files with codes. The bundled files have none, so a saved link is stored as `District/DS/GN`. Rebuild with `node scripts/build_gn_map.cjs adm2.geojson adm3.geojson adm4.geojson` (it now writes each code), then store the official codes. Saved name links keep working until then, provided the rebuilt names are unchanged.
- Not included: bulk saving of codes for name-matched divisions, and a mobile map.

---

# Pending

## 1. Export approval and watermark

**Start**
- Agree the approval order, and who approves requests from the highest role.
- List every download path (export jobs, form results, privacy subject export) and decide which need approval.

**Implement**
- Extend `ExportJob`: reason, approver, decision time, rejection note, file SHA-256. Add `pending_approval` and `rejected` to `JobStatus`.
- Require a reason in `CreateExportBodyDto` and create jobs as `pending_approval`.
- Remove the inline run in `createExportForCaller`, and run small jobs from the approve endpoint with `waitUntil` (D20).
- Deploy the export worker for large jobs (`worker` profile in `docker-compose.yml`), and let it claim only approved (`queued`) jobs.
- Include `pending_approval` in duplicate-request handling and its unique index.
- Start the file expiry at approval or completion, not at request.
- Add approve and reject endpoints: higher rank, same area, not the requester. Enforce the last rule in the database too.
- Re-check the requester's scope at approval and download.
- Add a cover sheet and headers with requester, approver, time and export ID. Decide how CSV carries this (header rows or a companion file).
- Hash the finished file and store the hash.
- Stop returning signed URLs in job views; add a download endpoint that logs each request, then issues a short-lived URL.
- Add a request dialog and an approval inbox to the dashboard.

**Done when**
- Self-approval, cross-area approval and running an unapproved job all fail, and each download has a log row.

## 2. Back-check sampling

**Already there:** manual rounds, uniform random draw, high-risk arm, accuracy estimate, supervisor outcomes (`back-checks/`).

**Start**
- Replace the 5 to 50 record count in `StartRoundDto` with the household draw (D21).
- Update `record-risk-ranking.md` to match.

**Implement**
- Draw 5% of households per GN division (round up) and one random record from each, apart from the risk arm.
- Add a monthly job that opens one round per area without duplicating a period.
- Add an assignee; reject anyone who collected any record in that household, and fall back to the supervisor.
- Allow `team_member` to read and submit only their own assigned tasks.
- Add a mobile task list and offline form for member count, age, highest education, Aswesuma and Samurdhi. Do not send the original answers to the phone.
- Compare on the server (age within 1 year, others exact); store match or mismatch per question.
- Let the supervisor confirm the result before it counts.
- Report mismatch rate by GN division only, with the D18 minimums.

**Done when**
- No officer can receive their own household, and rerunning the monthly job creates nothing new.

## 3. Anomaly engine

**Already there:** `back-checks/risk.ts` ranks records with named reasons; shared form validators in `packages/grs_core`.

**Start**
- Write a table of each rule: impossible (block) or unusual (flag), with its threshold.
- Confirm income is collected. It is not in the `Client` or `Household` schema now, so skip that rule unless added.

**Implement**
- Block impossible values in the phone and web forms, and check the same limits in the API.
- Capture form start and end times on the phone using a clock that survives time changes (see `tap_clock.dart`). This is shared with feature 4.
- Add household-size and form-duration rules to `risk.ts`.
- Add a boundary-distance rule for back-check selection only (D19), with an allowance for GPS error.
- Persist flags after sync so they reach the back-check queue without a supervisor recomputing them.
- Add confirm, correct and dismiss actions with a note.
- Tune thresholds with pilot data.

**Done when**
- A flagged record still syncs and stays unchanged until a person acts.

## 5. Device fleet health

**Already there:** `/auth/heartbeat`, `client_diagnostics`, remote device commands.

**Start**
- Create a device-status table keyed by account and install ID.
- Decide who "support" is and what counts as stuck, outdated and silent.

**Implement**
- Extend `HeartbeatDto` with version, last sync, free storage, battery, queue count and last error code. Keep fields optional for older apps.
- Send it on app open and after sync from `sync_engine.dart`.
- Add a scoped device list page with no citizen fields.
- Alert on old version, stuck queue and silence, with a cooldown. Run the silence check from external cron.

**Done when**
- A phone that stops reporting appears as silent, and the payload holds no personal data of citizens.

## 10. Helpdesk

**Already there:** `report_problem_screen.dart` shares a scrubbed text report and uploads nothing.

**Start**
- Add tables for tickets, ticket events and attachments.
- Agree escalation times and attachment retention.

**Implement**
- Add ticket endpoints with the states open, in progress, resolved, closed, and an escalation level.
- Queue tickets offline in the phone database with an idempotency key; keep the share option as a fallback.
- Block capture on citizen screens; allow screenshots elsewhere with a redaction tool and preview.
- Store screenshots in private storage with size limits; scrub the text on the server.
- Add a supervisor inbox and ticket history to the dashboard.
- Escalate overdue tickets from external cron.

**Done when**
- A ticket written offline arrives once, and only the right area can read it.

## 4. Enumerator dashboard

**Start**
- Finish the start and end times from feature 3.

**Implement**
- Add daily totals: forms and sync failures per officer; flags, mismatches and median duration per GN division (D18).
- Compute it nightly in Sri Lanka time, and recompute recent days because phones sync late.
- Build a dashboard page scoped to the supervisor's area.
- Compare each GN division with the area's median, show the sample size, and apply the D18 minimums.
- Do not rank officers or apply automatic penalties.

**Done when**
- Totals match source rows and a supervisor cannot read another area.

## 11. Retention and legal hold

**Already there:** subject export and erase, dry-run anonymisation (`privacy/`), `grs_run_retention()`, draft `docs/privacy/retention-policy.md`.

**Start**
- Get periods per data type and a lawyer's view on holds against PDPA erasure requests.
- List every delete path: erase, anonymise, hard delete, import rollback, scheduled SQL purges, storage cleanup.

**Implement**
- Add tables for retention periods, dry-run runs and holds (record, household or area; reason, owner, review date).
- Write one database function that answers "is this held?" and enforce it with triggers, so SQL jobs cannot bypass it.
- Handle held rows in bulk jobs by skipping and reporting them.
- Record an erasure request that a hold blocks, so it can be handled later.
- Schedule dry runs, require admin approval of that exact set, then anonymise or delete; re-check holds at run time.
- Remind owners when a review date passes. Do not release holds automatically.

**Done when**
- A test for each delete path shows held data survives.

## 12. API keys and webhooks

**Start**
- Get a signed data-sharing agreement and field list per agency.
- Define what "approved data" means.

**Implement**
- Add tables for keys, call logs, webhook endpoints, events and deliveries.
- Show a key once, store only its hash, and support scopes, expiry, rotation and revoke.
- Create a separate read-only, versioned `/partner` API that returns only approved fields, scoped by area.
- Rate-limit each key (reuse `rate-limit.service.ts`) and log every call.
- Send webhooks with event ID, type and time only; sign with HMAC including a timestamp.
- Retry with backoff from a worker, then mark failed and allow replay.
- Accept only HTTPS URLs and block private network addresses.

**Done when**
- Revoked, expired and out-of-scope keys fail, and no payload holds personal data.
