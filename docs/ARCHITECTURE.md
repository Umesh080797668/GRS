# GRS Architecture Overview

> Audience: engineers joining the project, reviewers, and anyone assessing the platform's security posture.
> Related: [Decisions](DECISIONS.md) · [Security hardening](SECURITY_HARDENING.md) · [Role matrix](ROLE_ENDPOINT_MATRIX.md)

## 1. System context

```mermaid
flowchart TB
    subgraph Field["Field (untrusted network, shared devices)"]
        M["📱 Flutter mobile app<br/>Drift + SQLCipher · Riverpod"]
    end
    subgraph Office["Office / district (browser)"]
        D["🖥️ Next.js dashboard<br/>static export"]
    end

    subgraph Edge["Delivery"]
        CF["Cloudflare Workers<br/>dashboard assets + CSP headers"]
        GH["GitHub Releases<br/>signed APKs"]
    end

    subgraph Compute["Vercel (Tokyo, hnd1)"]
        API["NestJS API<br/>auth · scope · sync · imports · reports"]
        W["Export worker<br/>(node dist/src/jobs/export-worker.js)"]
    end

    subgraph Data["Supabase (Tokyo)"]
        PG[("PostgreSQL<br/>forced RLS · triggers · pg_cron")]
        OS[("Private object storage<br/>export files, 24 h expiry")]
    end

    SMTP["SMTP provider<br/>verification / reset mail"]
    OBS["Sentry · OTLP collector<br/>Prometheus scrape"]

    M -->|"HTTPS · JWT · Idempotency-Key"| API
    D --> CF
    D -->|"HTTPS · JWT + HttpOnly refresh cookie"| API
    M -.->|"OTA update: download + SHA-256 check"| GH
    API --> PG
    W --> PG
    W --> OS
    API --> SMTP
    API --> OBS
```

## 2. Components

| Component | Path | Responsibility |
| --- | --- | --- |
| API | `apps/api` | Auth, accounts, areas, sync, households/clients, visits, back-checks, duplicates, imports, reports/exports, forms, announcements, SDA, releases, audit, privacy |
| Dashboard | `apps/dashboard` | Admin UI; static export; talks only to the API |
| Mobile | `apps/mobile` | Offline capture, encrypted local DB, sync, Level 4 tools |
| `grs_core` | `packages/grs_core` | Shared Dart models, validators, API client, DD campaign module |
| `grs_ui` | `packages/grs_ui` | Shared design system (tokens, widgets, trilingual typography) |
| Database | `apps/api/prisma` (schema and `migrations/`) | Schema (54 models), SQL migrations, RLS policies, triggers |

### API modules (`apps/api/src`)

`auth` (login, MFA, sessions, devices) · `accounts` (users, assignments, bulk credentials) · `areas` (district → GN → team) ·
`sync` (push/area/changes) · `households` · `clients` · `duplicates` · `imports` · `jobs` (queue, exports, worker) ·
`stats` · `visits` (outcomes, coverage, forecasting, redeployment) · `back-checks` (risk ranking, rounds) ·
`forms` (pilot and national extra questions) · `announcements` (area corrections) · `audit` (action log, audit feed) · `sda` · `lookups` · `releases` (OTA metadata) · `privacy` (retention, DSR) · `email` · `common` (scope, guards,
idempotency, rate limit, logging) · `config` · `prisma`.

## 3. Trust boundaries & request pipeline

```mermaid
flowchart LR
    R(["Request"]) --> V["App-version gate<br/>HTTP 426 if outdated"]
    V --> RL["Postgres-backed<br/>rate limiter"]
    RL --> JW["JWT verify<br/>RS256/ES256, kid, pinned alg"]
    JW --> PR["Profile check<br/>active · token_version"]
    PR --> RB["Role guard<br/>+ ScopeService"]
    RB --> ID["Idempotency-Key<br/>replay check"]
    ID --> DBL[("PostgreSQL<br/>forced RLS + triggers")]
    DBL --> AL["Hash-chained<br/>audit ledger"]
```

Authorisation is **enforced twice**: by the API's `ScopeService` and by RLS policies in PostgreSQL. Dedicated tests
assert that both layers agree for every role.

## 4. Data flows

### 4.1 Sign-in and session

1. Client posts ID/e-mail + password. API verifies with Argon2id; failures are uniform and progressively locked out.
2. Privileged roles must complete TOTP (or a recovery code) when MFA is enforced.
3. API issues a short-lived **access JWT** (default 15 min) and a rotating **refresh token** (default 30 days).
   Web: refresh token in an **HttpOnly** cookie. Mobile: tokens in the platform keystore (`flutter_secure_storage`).
4. Every request re-checks the profile (`active`, `token_version`), so revocation takes effect immediately.
5. Replaying an old refresh token revokes that sign-in's whole token family (other devices are left alone) and records a
   `refresh_token_reuse` security event; a 15-second grace window tolerates concurrent-refresh races.

### 4.2 Offline capture → sync

```mermaid
sequenceDiagram
    autonumber
    actor A as Field agent
    participant App as Mobile app
    participant L as Local DB (SQLCipher)
    participant API as GRS API
    participant PG as PostgreSQL (RLS)

    A->>App: Download my area (online, once)
    App->>API: GET /v1/sync/area (paged, resumable)
    API->>PG: Scope-filtered read
    API-->>App: Houses for the agent's own team
    App->>L: Store encrypted

    A->>App: Capture client + consent (offline)
    App->>L: Persist as Pending
    App->>API: POST /v1/sync/push (batch, Idempotency-Key)
    API->>PG: Validate scope · upsert · audit
    API-->>App: Accepted / rejected per record
    App->>L: Mark Synced (locked) or Rejected
    App->>API: GET /v1/sync/changes?cursor=…
    API-->>App: Team changes since cursor
```

Key properties: writes are idempotent; rejected records are never silently dropped (Fix & Resubmit); the client
paces itself with jitter, back-off and `Retry-After`.

### 4.3 Import and export

- **Import:** dashboard uploads Excel/CSV → rows land in `import_staging` → validated → reviewed per batch →
  committed to households. Nothing reaches live tables unvalidated.
- **Export:** dashboard requests a report with a reason → row in `export_jobs` as `pending_approval` → a higher role in
  the same area approves → the API (small) or the worker (large) streams a watermarked XLSX/CSV to a temp file, records
  its SHA-256 and uploads it to **private** object storage → each download is logged and gets a 2-minute signed link.
  Files expire after 24 hours. Cells are neutralised against spreadsheet formula injection; Sinhala/Tamil text is
  NFC-normalised. See [export approval](runbooks/export-approval.md).

### 4.4 Duplicate detection

On entry, the app warns locally; on sync, the API looks for existing clients that share a normalised phone or WhatsApp
number (E.164), or the same normalised name within the same household / GN division, and writes
`duplicate_candidates` for reviewer decision in the dashboard. Reviewers merge or dismiss; decisions are audited.

### 4.5 OTA app update

1. App calls the releases endpoint; the API returns version, `min_supported_version`, APK URL and SHA-256.
2. Builds below the minimum are refused with HTTP 426.
3. The updater downloads only from an allow-listed host (GitHub releases or the API host), verifies the SHA-256, then
   hands the APK to Android's installer, which independently enforces signing-key continuity.
   Threat model: [`docs/security/mobile-hardening.md`](security/mobile-hardening.md#4-apk-update-channel).

### 4.6 Remote lock / wipe and integrity signal

An administrator queues a `lock` or `wipe` for an account (optionally one installation) in `device_commands`. The app polls
`GET /v1/device/commands` on start-up, resume and heartbeat, executes the command locally (wipe: erase database + keys, then
acknowledge, then clear the session; lock: acknowledge, sign out, keep data) and acknowledges through
`POST /v1/device/commands/:id/ack`. Once a day the app reports allow-listed root/tamper indicators to
`POST /v1/device/integrity`; they are stored as security events and never block the user. Scrubbed crash/ANR reports are uploaded in
the background to `POST /v1/device/diagnostics` (30-day retention). Administrators issue commands and review events and
reports on the dashboard's *Device security* page. A phone out of contact for more than 30 days ends its session locally
(lock semantics) until it reconnects. Details and limits:
[`security/mobile-hardening.md`](security/mobile-hardening.md#3-root-tamper-signal-and-remote-lockwipe).

## 5. Data protection summary

| Data | At rest | In transit | Notes |
| --- | --- | --- | --- |
| Field records on device | SQLCipher (key in Keystore) | n/a | Wiped on user switch; fresh-install marker clears stale keychain |
| Sensitive columns | Envelope encryption + blind index for lookups | TLS | See [field-encryption runbook](runbooks/field-encryption.md) |
| Passwords | Argon2id | TLS | Breached-password check via k-anonymity |
| Exports | Private bucket, 24 h expiry | TLS | Access-logged |
| Audit trail | Append-only, hash-chained | — | See [audit-ledger runbook](runbooks/audit-ledger.md) |

## 6. Deployment topology

| Environment | API | Dashboard | Database | Notes |
| --- | --- | --- | --- | --- |
| Local | `pnpm --filter api start:dev` or `docker compose up` | `pnpm dev` | local Postgres (compose) or Supabase | see [environments](infrastructure/environments.md) |
| Production | Vercel (`hnd1`) | Cloudflare Workers | Supabase (Tokyo) | API deployed before dashboard |

## 7. Observability

Request IDs on every response (`x-request-id`), Prometheus metrics (`METRICS_TOKEN`-protected), OpenTelemetry traces
(enabled by `OTEL_EXPORTER_OTLP_ENDPOINT`), structured JSON logs with recursive PII scrubbing, Sentry for API errors.
Health: `GET /health`, `/health/live`, `/health/ready`.
