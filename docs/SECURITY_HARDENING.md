# Security, reliability and API-quality hardening

Everything here uses free, open-source or free-tier tools only. Status is stated plainly:
**Done** = implemented and covered by tests, **Foundation** = code and tooling are in place
but a deployment decision or data migration is still needed, **Operational** = a procedure
or workflow, not application code.

| # | Item | Status | Where |
|---|------|--------|-------|
| 1 | Web refresh token in HttpOnly cookie, rotation, reuse detection | **Done** (needs same-site deployment) | `auth/refresh-cookie.ts`, `auth.service.ts`, dashboard `lib/api.ts` · [web-session-cookie](runbooks/web-session-cookie.md) |
| 2 | Asymmetric JWT (RS256/ES256), `kid`, rotation, pinned algorithms | **Done** | `auth/jwt-keys.service.ts` · [key-rotation](runbooks/key-rotation.md) |
| 3 | MFA (TOTP + recovery codes) for super_admin, admin, cg, dc | **Done** (WebAuthn not implemented) | `auth/mfa/*`, dashboard `MfaStep`, mobile `mfa_panel.dart` · [mfa-rollout](runbooks/mfa-rollout.md) |
| 4 | Version gate trusts verified claims only | **Done** | `config/version-gate.guard.ts` |
| 5 | One limiter for all instances, global default, strict export/sync/report | **Done** (Postgres-backed, no Redis) | `common/security/rate-limit.guard.ts` |
| 6 | Breached-password check, progressive lockout + alerts, new-device alerts, session management | **Done** | `password-policy.service.ts`, `auth.service.ts`, `device-tracking.service.ts`, `sessions.service.ts`, dashboard `/security` |
| 7 | Field-level (envelope) encryption + blind index | **Done** (phone/WhatsApp numbers; switch on with `FIELD_ENCRYPTION_ENABLED` after the backfill) | `common/crypto/*`, `scripts/field-encryption.cli.ts` · [field-encryption](runbooks/field-encryption.md) |
| 8 | Scope enforced in the database as well | **Done** (flag `RLS_SCOPE_ENABLED`; policies fixed and proven by `verify-rls.sql`) | `prisma/rls-context.ts`, migration 22 · [rls](runbooks/rls-defense-in-depth.md) |
| 9 | Tamper-evident audit trail | **Done** (hash-chained append-only ledger) | migration 18 · [audit-ledger](runbooks/audit-ledger.md) |
| 10 | Pipeline: dependency/secret/static scanning, provenance, pinning | **Done** (hosted runs are opt-in) | `.github/*`, `scripts/security-scan.sh`, [pentest scope](security/pentest-scope.md) |
| 11 | Observability: request id, metrics, tracing, probes | **Done** | `common/observability/*`, `tracing.ts` · [observability](runbooks/observability.md) |
| 12 | Background jobs: retries, dead-letter, idempotent enqueue | **Done** (on Postgres, not BullMQ; stats refresh is cron-driven and single-flight when triggered on demand) | `jobs/export-job.service.ts`, `stats/stats.service.ts`, migration 18 |
| 13 | Backups, PITR options, restore drill, RPO/RTO | **Operational** | [backup-restore](runbooks/backup-restore.md), `restore-verify.yml` |
| 14 | DB safety: pooler, timeouts, indexes, expand/contract migrations | **Done** | migration 19, `scripts/sql/db-safety.sql`, `scripts/check-migrations.mjs` · [zero-downtime](runbooks/zero-downtime-migrations.md) |
| 15 | Idempotent writes (`Idempotency-Key`) | **Done** (API, SDA offline queue and household sync push) | `common/idempotency/*`, `sda_offline.dart`, `api_client.dart` |
| 16 | API versioning, typed clients, contract tests, deprecation policy | **Done** (TypeScript client; Dart client is a documented step) | `openapi/openapi.json`, `src/openapi/*` · [versioning](api/versioning-and-deprecation.md) |
| 17 | Test depth | **Done** (real-DB suites run in CI only) | permission matrix, DTO fuzzing, `api-real-db.yml`, `tests/load/sync.k6.js` |
| 18 | Retention, access/erasure requests, PDPA | **Done in code** (export, erasure, scheduled log retention, retention anonymisation); the periods and wording still need legal sign-off | `privacy/*`, `grs_run_retention()` · [privacy](privacy/retention-policy.md) |

## Rollout order (do not skip steps)

1. Back up the database. Apply migrations `18` to `22` in order (`21` uses `CONCURRENTLY`, run it with psql, not in a
   transaction wrapper), then `node scripts/check-migrations.mjs --from 17`.
2. Run `node scripts/generate-security-keys.cjs`, store the output in your secrets manager,
   set `JWT_SIGNING_KEY`, `DATA_ENCRYPTION_KEYS`, `BLIND_INDEX_KEY`, `METRICS_TOKEN`.
   Keep `JWT_ACCEPT_LEGACY_HS256=true` for one deploy so no one is signed out, then remove it.
3. Run `pnpm --filter api exec prisma generate`. Deploy the **API first**, then the dashboard.
   The API still accepts old dashboard/mobile builds except where noted below.
4. Decide the web-session topology ([web-session-cookie](runbooks/web-session-cookie.md))
   **before** deploying the new dashboard.
5. Roll MFA out with `MFA_ENFORCEMENT=soft`, have every privileged user enrol, then switch to
   `hard` ([mfa-rollout](runbooks/mfa-rollout.md)). Raise the minimum supported mobile version
   so old app builds (which cannot show the MFA step) are retired.
6. Set the role timeouts from `scripts/sql/db-safety.sql`.
7. Turn on the hosted security workflows when ready (`ENABLE_HOSTED_SECURITY=true`).
8. Protect personal data at rest: follow [field-encryption](runbooks/field-encryption.md) (index, encrypt, then
   `FIELD_ENCRYPTION_ENABLED=true`).
9. Enable the database-level scope check in staging first (`RLS_SCOPE_ENABLED=true`, see [rls](runbooks/rls-defense-in-depth.md)).

## New environment variables

| Variable | Default | Purpose |
|---|---|---|
| `JWT_SIGNING_KEY` / `_FILE` | – | Private signing key (PKCS8 PEM). Enables asymmetric mode |
| `JWT_ALGORITHM` | `RS256` | `RS256` or `ES256` |
| `JWT_SIGNING_KID` | key thumbprint | `kid` header value |
| `JWT_VERIFY_PUBLIC_KEYS` | – | JSON `[{kid,pem}]` of retired keys still accepted |
| `JWT_ACCEPT_LEGACY_HS256` | `false` | Accept old HS256 tokens during migration only |
| `JWT_REQUIRE_ASYMMETRIC` | `false` | Refuse to start without `JWT_SIGNING_KEY` |
| `DATA_ENCRYPTION_KEYS` / `_FILE` | – | `kid:base64(32 bytes)` list; first encrypts. Needed for MFA |
| `BLIND_INDEX_KEY` / `_FILE` | – | HMAC key for searchable encrypted fields |
| `FIELD_ENCRYPTION_ENABLED` | `false` | Encrypt phone/WhatsApp numbers on write (needs both keys; run the backfill first) |
| `RLS_SCOPE_ENABLED` | `false` | Run broad reads under the caller's database role (second scope layer) |
| `MFA_ENFORCEMENT` | `hard` | `hard` / `soft` / `off` |
| `MFA_REQUIRED_ROLES` | `super_admin,admin,cg,dc` | Roles that must enrol |
| `MFA_ENFORCE_AFTER` | – | ISO date before which `hard` behaves like `soft` |
| `MFA_ISSUER` | `GRS` | Name shown in authenticator apps |
| `AUTH_COOKIE_SAMESITE` | `strict` | `strict` / `lax` / `none` |
| `AUTH_COOKIE_DOMAIN` | – | e.g. `.example.lk` to share across subdomains |
| `AUTH_COOKIE_NAME` | `__Secure-grs_rt` (prod) | Cookie name |
| `WEB_REFRESH_IN_BODY` | `false` | Legacy: also return the refresh token in JSON (migration only) |
| `PASSWORD_BREACH_CHECK` | `enforce` | `enforce` / `warn` / `off` |
| `PASSWORD_BREACH_API` | HIBP range API | Override (e.g. a self-hosted mirror) |
| `RATE_LIMIT_ENABLED` | `true` | Global limiter switch |
| `RATE_LIMIT_DEFAULT_LIMIT` / `_WINDOW` | `300` / `60` | Default per user/IP per window (seconds) |
| `IDEMPOTENCY_REQUIRED_PREFIXES` | – | Comma list of paths that must send `Idempotency-Key` |
| `METRICS_TOKEN` | – | Enables `/metrics` (bearer token) |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | – | Enables tracing |
| `OTEL_TRACES_SAMPLER_ARG` | `0.1` | Fraction of requests traced |

All secrets accept a `NAME_FILE` variant that reads the value from a file (Docker/Kubernetes
secrets, Doppler/Infisical/Vault agents, SOPS-decrypted files).

## Known limits

* Mobile builds older than this release cannot complete sign-in for roles that need MFA. Raise
  `minSupportedVersion` when you switch MFA to `hard`.
* After encryption is on, client search by phone is an exact number or the last 4 digits (see the field-encryption runbook).
* Real-database test suites and the Flutter code could not be run in the environment where this
  work was prepared; run `bash scripts/ci.sh` and the `api-real-db` workflow before releasing.
* WebAuthn/passkeys, a Redis rate limiter and BullMQ were deliberately not added (they need
  paid or additional infrastructure; the Postgres-backed equivalents cover the same guarantees).
