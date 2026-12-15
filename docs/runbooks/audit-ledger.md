# Runbook: tamper-evident audit trail

## What is recorded

* `access_log`: every read of personal data and every export (existing).
* `client_audit`, `account_audit`: record and account changes (existing).
* `security_events`: failed logins, lockouts, new devices, token reuse, MFA events, session revocations, DSAR export/erasure.
* **`audit_ledger`**: for every row inserted into the four tables above, a database trigger appends one ledger row holding only
  a SHA-256 of that row, chained to the previous ledger row (`row_hash = SHA-256(prev_hash | seq | table | id | payload_hash | time)`).

The ledger contains **no personal data**, so erasing a person (or retention deleting old logs) never breaks it. It is append-only:
`UPDATE`, `DELETE` and `TRUNCATE` are refused by triggers.

Logs and error reports never include tokens or personal data (PII scrubber, Sentry scrubber, `security_events` store ids and
counts only).

## Verify (monthly, and after any incident)

```sql
SELECT grs_verify_audit_ledger();   -- NULL = intact, otherwise the first broken chain_seq
```

## Anchor the chain head in write-once storage (free)

A database owner could rewrite the whole chain. Anchoring the newest hash somewhere they cannot edit closes that gap:

```sql
SELECT * FROM grs_audit_ledger_head();   -- chain_seq | row_hash | at
```
Publish that line weekly to something append-only and external: a signed git tag or a GitHub Release note in a repository the
database admins cannot rewrite, a Cloudflare R2/Backblaze B2 bucket with object lock, or simply an email to the data-protection
officer. To check an anchor later, confirm the ledger row with that `chain_seq` still has that `row_hash` and the chain verifies.

## Source-row checks

To prove an old `access_log`/`security_events`/audit row was not edited: recompute
`encode(sha256(convert_to(to_jsonb(row)::text,'UTF8')),'hex')` and compare it with `audit_ledger.payload_hash`
for the same `source_table`/`source_id`. (Rows scrubbed by an erasure request will intentionally differ; that erasure is
recorded as a `dsar_erase` event.)

## Retention

`grs_run_retention()` (scheduled daily by `pg_cron` when available) removes expired tokens, rate-limit counters, idempotency keys,
email codes and, after 400 days, `access_log`/`security_events`/`login_devices`. Ledger rows are kept.
