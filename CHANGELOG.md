# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project adheres to
[Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added (device fleet health)
- Heartbeat accepts optional device status; the mobile app sends it on app open and after sync.
- Dashboard page **Device health** and `GET /v1/device-health`, scoped by area, in English, Sinhala and Tamil.
- Email alerts for silent, stuck and outdated phones (`DEVICE_ALERTS_ENABLED`), with the `device-alerts.yml` cron.
- Migration 57. Apply it, deploy the API and dashboard, then release the app.

### Changed (training mode, breaking)
- One temporary training database shared by all trainees replaces the per-environment databases. Configure
  `TRAINING_DATABASE_URL` (replaces `TRAINING_DATABASE_URLS`), `TRAINING_STARTS_ON` and `TRAINING_ENDS_ON`.
  Training is refused outside those dates. Sign-in no longer asks for an environment name.
- `.github/workflows/training-reset.yml` now provisions, resets and cleans up. The repository variable is
  `ENABLE_TRAINING_LIFECYCLE` (was `ENABLE_TRAINING_RESET`); the secrets are `TRAINING_SETUP_URL` and
  `TRAINING_PASSWORD`.
- Training audit logs are archived in `training_archive.audit` before every reset and cleanup.
- Wrong passwords no longer lock an account in training, because trainees share accounts.
- The synthetic data now has 100 households and 50 people.

### Changed (export approval)
- A Super Admin's own exports need no approval: they start at once, and are still logged and watermarked. Apply
  migration 56. Super Admin requests that were still waiting are closed and can be made again.

### Added (export approval and watermark)
- Exports need a reason and approval by a higher role in the same area before they run. Dashboard request panel and approval inbox, in English, Sinhala and Tamil.
- Cover sheet and page headers (`.xlsx`) or leading rows (`.csv`) naming the requester, approver, times, reason and export ID. SHA-256 of each file.
- `GET /v1/exports/approvals`, `POST /v1/exports/:id/approve`, `/reject` and `/download`. Every download is logged in `export_downloads`.
- Export kind `form_answers`, and `--poll=<seconds>` for the export worker.
- Migrations 54 and 55. Apply both, then deploy the API and dashboard together.

### Changed (breaking, export approval)
- `POST /v1/exports` requires `reason` and returns a `pending_approval` job. Job views no longer include `signedUrl`.
- `GET /v1/forms/export` is removed; use the `form_answers` export.
- The duplicate review list can no longer be printed from the Reports page; export it instead.
- `EXPORT_AUTO_WORKER` is no longer read.

### Added (GIS coverage map)
- Dashboard **Coverage map** page with district, DS and GN drill-down, unsurveyed, unmatched and past-deadline styles, and a table of the same figures. English, Sinhala and Tamil.
- `GET /v1/stats/coverage-map`: household counts per area within the caller's scope. No coordinates.
- Migration 53 adds `gn_divisions.gn_code`. Super Admin and Admin can set it with `PATCH /v1/areas/gn/:id` or by linking an outline on the map.
- `scripts/build_gn_map.cjs` keeps each GN code from the source boundary files.

### Added (feature flags)
- Super Admin switches for exports, household imports and individual extra-question forms, with a required reason and an audit event. The API enforces export and import; paused forms are hidden from web entry. Sync is not affected.

### Added (web drafts and sync tests)
- `GET /v1/auth/draft-key` returns a per-user key. The web app uses it to encrypt drafts kept in the browser.
- Real-database tests for a phone returning after 30 days offline; merge rules are in `docs/SYNC_MERGE.md`.
- A 5,000,000-row export benchmark (`docs/benchmarks/m7_5m_export.md`).

### Changed
- Dashboard: the data entry page has a new stepper layout.

### Fixed (exports, sync, privacy and sign-in follow-ups)
- XLSX exports continue on a new sheet after Excel's row limit.
- A long-running export renews its lock, so it is not treated as dead and started again.
- Export memory no longer grows from error listeners added while writing.
- Sync does not overwrite a correction saved while the same batch is being processed, or one the phone never saw
  because the reply to its first upload was lost.
- Mobile: a house is marked finished only after its records reach the server, and records refused because the house
  had left the team are queued again when it returns.
- Mobile: a remote wipe already carried out is acknowledged, not run again.
- Extra answers with a missing or invalid required value are rejected, and a resent first upload no longer replaces
  answers saved by someone else.
- A verification email is reported as sent only after it has been; an undelivered code does not start the resend wait.
- Duplicate confirmations run one at a time, so two opposite ones cannot link records in a circle.

### Security (team limits, duplicates and first sign-in)
- A CDC secretary can no longer set or raise a team's member limit above the default of 10 (`TEAM_LIMIT_FORBIDDEN`).
- Duplicate review and CDC secretary duplicate reports mask personal details from outside the viewer's area.
- A forced password change by an MFA-enrolled user is saved only after the second factor passes.

### Fixed (mobile safety, SDA, audit and import follow-ups)
- Apply migration `43_audit_once_and_member_count.sql` before deploying the API.
- Mobile: unsent or unreadable data from a previous user is never wiped.
- Mobile: a new area is pulled in full, and switching area is blocked while work is unsent.
- Mobile: a late server reply no longer affects a newer edit, and unsent household answers survive house removal.
- SDA entries stay editable after their school is deleted, and failed extra answers no longer create duplicates.
- Corrections and duplicate confirmations write one audit entry.
- Web data entry can retry extra answers that failed to save.
- CSV import saves the household member count.

### Fixed (area, plan and sync follow-ups)
- Switching GN area applies to that sign-in only; other devices keep their area.
- Saving the SDA plan sends only changed cells and refuses to overwrite someone else's change.
- Offline records using a since-retired lookup code still sync (apply migration `42_lookup_retired_at.sql` before deploying).
- Mobile: a server change skipped because of an unsent edit is kept and applied later.

### Fixed (erasure and audit follow-ups)
- Erasure matches the head of household despite honorifics, punctuation, word order and invisible characters; duplicates of the erased person no longer count as other residents.
- Typed household answers removed by erasure can no longer be uploaded again by a phone.
- Subject export includes the house address (and head name when the subject is the head).
- SDA offline saves are retried after platform lock, required update or an in-progress request instead of being marked failed.
- Starting MFA enrolment from a signed-in session now requires `currentPassword` (API change).
- Field agents can no longer change extra answers that are already saved.
- Switching GN area no longer carries the old team into the new area.
- Offline records are dated by when they were taken on the phone, not when they were uploaded (new uploads only).
- A house whose clients were all deleted can now be deleted.
- Signing out of one browser no longer signs out the others.
- Password reset codes allow 20 wrong guesses per account per day.
- A release's "mandatory" flag is saved (apply migration `41_release_mandatory.sql` before deploying).
- Progress and beneficiary reports apply the gender and date filters to people counts.
- Areas with unassigned houses but no teams now appear in the stats rollup.
- A team leader must be an active CDC secretary of that team.
- Creating, importing or deleting a team's houses refreshes its dashboard counts.

### Fixed
- API: the finished-house count for DC and SDA callers could include houses outside their area.
- API: filtering houses by team and assigned/unassigned status ignored the team.
- API: a DC account with no district could reopen or finish houses anywhere.
- API: confirming duplicates could link records in a circle, leaving all of them out of the counts.
- Records: correcting or deleting a record jumped back to the first page.

### Fixed
- Record corrections: blank education, qualification, stream, job and "information provided by" fields were
  filled with default values and saved. The household address was also copied into the person's record.
- Record corrections: clearing the name reported success but kept the old name.
- Add house: welfare and special-needs ticks carried over to the next house.
- Edit house: required extra questions were not checked.
- Houses: switching GN division quickly could show the previous division's teams and houses.

### Removed
- Dashboard: the separate **Records & Corrections** menu entry and `/records` page. Records are on the
  GN and houses screen, which CG users can now open (view-only for houses).

### Fixed
- Area corrections: sync and duplicate reasons were shown as internal codes, including in Sinhala and Tamil.
- Area corrections: a duplicate across two DS divisions could be listed for the wrong SDA, or missed.
- Targets: setting a deadline for more than 1000 areas at once failed.
- Mobile: DC accounts no longer request corrections they cannot receive.

### Added
- **Two-step verification on mobile.** Setup now shows a QR code and can open the authenticator app on the same
  phone. A recovery code now sets up a new authenticator, as on the web. A failed setup request can be retried.
- **Survey map.** The Progress page shows people surveyed by district, DS division and GN division
  (`GET /v1/stats/map`), limited to the caller's own area.
- **Targets and forecasting.** SDAs and super admins set GN deadlines, see areas likely to miss them and get
  suggested staff moves (`GET /v1/visits/forecast`, `PUT /v1/visits/targets`). Apply `35_gn_targets.sql`.
- **Weekly redeployment.** A GN boundary map with suggested agent moves from nearly finished areas to lagging
  ones (`GET /v1/visits/redeployment`).
- **Voice input (mobile).** On-device speech to text in English, Sinhala and Tamil, with review before use.
  Build with `--dart-define=VOICE_INPUT=false` to leave it out. See `docs/VOICE_INPUT.md`.
- **SDA form questions.** Pilot forms also cover the SDA forms. Apply `37_sda_forms.sql`.
- **Area corrections.** SDAs and super admins see areas with repeated back-check mistakes and send announcements
  that appear on the web dashboard and mobile home screen for 14 days. Apply `39_announcements.sql` first.
  Repeats also count duplicates and rejected syncs. Includes read receipts and Android notifications.
- **Skills analytics.** A dashboard page (`/skills`) and `GET /v1/stats/skills-demand` show training demand and
  skills gaps by DS division or district. Aggregates only: groups under 10 are hidden and counts rounded down to 5.
  Vocational courses now take a training stream. Apply `38_course_stream.sql` before deploying the API.
- **Pilot forms.** Versioned extra questions for the client and household forms, tried in up to 25 GN areas before
  national release. A published question key keeps its type and option codes. Available on the mobile app and the
  web dashboard (data entry, houses, record correction), with counts on the Reports page, a per-record CSV and two
  extra columns in client exports. Apply `36_pilot_forms.sql` before deploying the API.

### Security
- Extra-question answers are field-encrypted (`DATA_ENCRYPTION_KEYS` required), removed when a client or household is
  soft-deleted or erased, and included in subject-access exports.

### Fixed
- CI gates failing after the recent features: Android permission check (`RECORD_AUDIO`), OpenAPI snapshot,
  `any` budget, migration lint (`37_sda_forms.sql`), traceability check and two unlabelled buttons.
- Mobile: extra answers not yet uploaded now block a user switch, and they and unsent visits trigger the sign-out warning.
- Dashboard: clicking a multiple-choice question's text no longer ticks its first option.
- Dashboard map: GN divisions that share a name are no longer given each other's count.
- `GET /v1/visits/forecast` and `PUT /v1/visits/targets` added to the role matrix.

### Security
- Row-Level Security on `mfa_factors` and `mfa_recovery_codes`. Apply `34_mfa_rls.sql`.

### Added
- **Revisit reminders** on the phone, 30 minutes before the planned time.
- Coverage and return-reason figures are now added up in the database. Apply `33_visit_stats.sql`.
- **Visit outcomes and revisits.** Field staff record what happened at each house and pick an evening, weekend or
  weekday revisit. A dashboard Coverage page shows who is still missed. Apply `32_household_visits.sql`.
- Back-check return reasons: a reason is now required for "Needs correction", and the Back-checks page
  lists the most common ones with a suggested validation or training fix. Apply
  `31_back_check_return_reasons.sql` before deploying the API.
- **Back-check rounds** with an accuracy estimate from a uniform random sample. Apply migration
  `30_back_check_rounds.sql`. Replaces `POST /v1/back-checks/select`.
- **Record risk ranking.** A "By risk" list on the Back-checks page with the reason and points for every flag.
  Apply migration `29_back_check_no_action.sql`.
- **GPS verification for back-checks.** Migration `28_gps_back_checks.sql`, `/v1/back-checks` endpoints, a dashboard
  Back-checks page and one-shot location capture in the Android app. Used only to choose records (Decision D15).
- **Remote lock / wipe for lost devices.** Migration `25_device_commands.sql`, `DeviceCommand` model,
  `POST /v1/security-admin/accounts/:id/device-commands` (super_admin/admin), `GET /v1/device/commands` and
  `POST /v1/device/commands/:id/ack` for the app. The app executes commands on start-up/resume/heartbeat: *wipe* erases the
  encrypted database and keystore, *lock* signs out and keeps data. Audited in the ledger. Real-database tests included.
- **Root/tamper signal.** `POST /v1/device/integrity` (allow-listed signals, stored as a security event) and a daily,
  non-blocking report from the app.
- **Crash/ANR diagnostics and "Report a problem".** Scrubbed local error log, Android exit-reason (ANR/crash) import through a
  native channel, and a trilingual Settings screen that shares the report through the system share sheet. No new SDK.
- **Certificate pinning (off by default).** `PINNED_CA_PEM_B64` build define pins the API client to given root CAs;
  `scripts/export-pinned-ca.sh` produces the value; `docs/security/pins.md` records it.
- Repository governance: `SECURITY.md`, `CONTRIBUTING.md`, `CHANGELOG.md`, `CODEOWNERS`, pull-request and issue
  templates, `.nvmrc`.
- Docs: `docs/ARCHITECTURE.md`, `docs/security/mobile-hardening.md`, `docs/refactoring/large-services.md`,
  `docs/infrastructure/environments.md`.
- Tooling: `apps/api/Dockerfile`, `docker-compose.yml`, `.dockerignore`, `scripts/check-env.cjs`,
  `scripts/check-any-budget.cjs`, `scripts/check-a11y-labels.cjs`, `scripts/local-test-db.sh`.

### Added (round 2)
- **Dashboard → Device security** (administrators): find an account, see its phones, queue a *Lock* or *Wipe* (wipe needs the
  user code typed to confirm), review command history, recent root/tamper and command events, and uploaded app crash reports.
  New admin endpoints: `GET /v1/security-admin/accounts/:id/devices`, `…/device-commands`, `…/device-events`, `…/diagnostics`.
- **Automatic crash/ANR upload.** Migration `26_client_diagnostics.sql`, `POST /v1/device/diagnostics` (server-side scrubbing,
  size caps, 200/hour per account, 30-day retention via `grs_run_retention()`), a bounded on-device outbox and a background
  uploader. `--dart-define=DIAGNOSTICS_UPLOAD=false` turns it off.
- **Offline expiry:** a device out of contact for more than 30 days (`OFFLINE_EXPIRY_DAYS`, `0` disables) must sign in again;
  data is kept, like a lock.
- Sessions now identify the phone: login, refresh, area switch, logout and heartbeat send `mobile-<installation id>` instead of the
  constant `mobile-device`.

### Fixed
- Migration 19 built its indexes without `CONCURRENTLY` despite saying so, and failed the repo's migration linter.
- Export/report previews: the live-data fallback for breakdown rows (district, DS, GN and team levels) was computed but
  never used, so rows showed zeros whenever area statistics were missing or all zero.
- **Screen readers could not activate** anything built on the shared `GrsBounceTouch` widget (settings rows, cards): it
  handled taps through `onTapDown`/`onTapUp`, which are not exposed as an accessibility action. It now exposes a labelled button.
- Seven icon-only buttons (back, close, clear, PIN backspace, password visibility) had no label.
- Stale tests: export column positions (now looked up by key), Level 4 scope tests (GN mode and legacy team mode are now
  tested separately), DC client search (house number term), and the real-database suites (user-code format, consent version,
  Level 4 delete rule).

### Changed
- `getChanges`, `login`, `updateAccount`, `createBulkAccounts` and the export report builders were split the same way
  (`sync-changes.ts`, `login-rate-limits.ts`, `account-update-policy.ts`, `account-bulk-policy.ts`,
  `export-report-queries.ts`, `export-row-mappers.ts`); `export-job.service.ts` 2,601 → ~1,275 lines, `sync.service.ts` 1,659 → ~950.
- `pushRecords` (1,005 lines) is now a ~65-line orchestrator; its validation, scope rules and bulk-SQL construction are pure,
  separately tested modules. `assertCanCreate` (422 lines) is a short pipeline over `account-create-policy.ts`. Export, auth and
  accounts services lost their types, constants and pure helpers to their own files (see `docs/refactoring/large-services.md`).
- API type-safety: removed `any` casts from the auth/config code, enabled `@typescript-eslint/no-explicit-any` as a warning for
  source files, and added an `any` budget ratchet (322 → 282 after merging upstream's dynamic Prisma-extension code; mine alone went 322 → 268) wired into `scripts/ci.sh`.
- Removed three dead team-tracking sets from the sync push.

### Notes
- Dart/Kotlin changes were written without a Flutter or Android SDK. Their pure logic was executed with a standalone Dart SDK,
  but `flutter analyze`, `flutter test` and an on-device check are still required before release.

## [2.0.2]

Baseline for this changelog. Everything delivered in milestones **M0–M6** (foundation, backend, mobile core, sync
engine, Level 4 features, web dashboard, duplicate detection) and the first parts of **M7** (reports & exports) is
described, with evidence, in [`docs/PROGRESS.md`](docs/PROGRESS.md).

[Unreleased]: https://github.com/Umesh080797668/GRS/compare/v2.0.2...HEAD
[2.0.2]: https://github.com/Umesh080797668/GRS/releases/tag/v2.0.2
