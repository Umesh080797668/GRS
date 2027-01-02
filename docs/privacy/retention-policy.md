# Data retention and deletion policy (draft for legal review)

> This is an engineering draft based on how the system works. It is **not legal advice**. Have it reviewed against the
> Personal Data Protection Act, No. 9 of 2022 (Sri Lanka), the guidance of the Data Protection Authority, and any
> programme-specific rules by qualified counsel before adopting it. Record the decisions in `docs/DECISIONS.md`.

## Principles

* Keep personal data only as long as the survey programme needs it, then erase or anonymise it.
* Collect the minimum; every field must have a purpose and an owner.
* Access to personal data is logged; the log itself is tamper-evident and contains no personal data in its ledger.

## Proposed retention schedule (set the real periods with the programme owner)

| Data | Where | Proposed period | Mechanism |
|---|---|---|---|
| Survey records (clients, households) | `clients`, `households` | Duration of the programme + N years (decide N) | Erasure on request; programme-end anonymisation job |
| Record change history (before/after snapshots) | `client_audit` | Same as the record | Scrubbed on erasure |
| Access log (who read/exported what) | `access_log` | 400 days | `grs_run_retention()` |
| Security events (logins, lockouts, MFA) | `security_events` | 400 days | `grs_run_retention()` |
| Known devices | `login_devices` | 400 days since last seen | `grs_run_retention()` |
| Staff phone status (version, sync, storage, battery) | `device_status` | 180 days after last report | API maintenance job |
| App crash / ANR reports (scrubbed) | `client_diagnostics` | 30 days | `grs_run_retention()` |
| Remote lock / wipe commands | `device_commands` | 400 days after issue, and never while still waiting for its device | `grs_run_retention()` |
| Refresh tokens | `refresh_tokens` | 30 days after expiry/revocation | `grs_run_retention()` |
| Rate-limit counters, idempotency keys, email codes | various | ≤ 7 days | `grs_run_retention()` |
| Export files | object storage + `export_jobs` | 24 h after completion; undecided requests lapse after 7 days | export expiry job |
| Export download log (who downloaded what) | `export_downloads` | 400 days | API maintenance job |
| Audit ledger hashes | `audit_ledger` | Kept (no personal data) | append-only |
| Database backups | off-platform | 30 daily + 12 monthly | storage lifecycle rule; erased data ages out of backups on this schedule (state this to data subjects) |

`SELECT grs_run_retention();` runs daily via `pg_cron` where available (migration 18); otherwise schedule it from any job runner.

## Roles

* **Controller / data-protection officer:** approves this policy and answers data-subject requests (see `data-subject-requests.md`).
* **Admin / super_admin:** may run access and erasure requests through the API; every use is logged.

## Review checklist for the data-protection review

- [ ] Lawful basis and purpose recorded for each collected field (age, phone, WhatsApp, address, household details, consent).
- [ ] Consent wording and how withdrawal is handled.
- [ ] Retention periods above confirmed or changed.
- [ ] Cross-border processing: database and storage regions, email provider, error-reporting provider (Sentry) and any analytics.
- [ ] Processor agreements with each provider.
- [ ] Breach-notification procedure (who decides, who notifies the Authority and data subjects, within what time).
- [ ] Data-protection impact assessment, given the volume of household data.
- [ ] Staff training and access review (quarterly list of who holds admin/super_admin/cg/dc).
