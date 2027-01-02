<div align="center">

<img src="docs/assets/banner.svg" alt="GRS — Global Research & Survey Platform by Zyntrix Systems" width="100%" />

<br />

**An offline-first, role-scoped, trilingual platform for national-scale household and skills data collection.**
Powering the *Door-to-Door National Skills Census 2026*
&nbsp;·&nbsp; දොරින් දොර කුසලතා සංගණනය 2026 &nbsp;·&nbsp; வீடு வீடாக திறன் பிரச்சாரம் 2026

<br />

[![Version](https://img.shields.io/badge/release-v2.0.2-C9A227?style=flat-square&labelColor=0B1F3A)](#-project-status)
[![Milestones](https://img.shields.io/badge/milestones-M0%E2%80%93M7%20complete-2E9E5B?style=flat-square&labelColor=0B1F3A)](#-project-status)
[![Security](https://img.shields.io/badge/security-RLS%20%C2%B7%20MFA%20%C2%B7%20audit%20ledger-2E9E5B?style=flat-square&labelColor=0B1F3A)](#-security--compliance)
[![License](https://img.shields.io/badge/license-proprietary-C9A227?style=flat-square&labelColor=0B1F3A)](#-license)

![NestJS](https://img.shields.io/badge/NestJS_11-E0234E?style=flat-square&logo=nestjs&logoColor=white)
![Next.js](https://img.shields.io/badge/Next.js_16-000000?style=flat-square&logo=nextdotjs&logoColor=white)
![React](https://img.shields.io/badge/React_19-20232A?style=flat-square&logo=react&logoColor=61DAFB)
![Flutter](https://img.shields.io/badge/Flutter-02569B?style=flat-square&logo=flutter&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript_5-3178C6?style=flat-square&logo=typescript&logoColor=white)
![Prisma](https://img.shields.io/badge/Prisma_6-2D3748?style=flat-square&logo=prisma&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/Supabase_Postgres-3ECF8E?style=flat-square&logo=supabase&logoColor=white)
![Vercel](https://img.shields.io/badge/Vercel-000000?style=flat-square&logo=vercel&logoColor=white)
![Cloudflare](https://img.shields.io/badge/Cloudflare-F38020?style=flat-square&logo=cloudflare&logoColor=white)
![pnpm](https://img.shields.io/badge/pnpm_9-F69220?style=flat-square&logo=pnpm&logoColor=white)

<br />

**[Overview](#-overview)** &nbsp;•&nbsp;
**[At a Glance](#-at-a-glance)** &nbsp;•&nbsp;
**[Architecture](#-architecture)** &nbsp;•&nbsp;
**[Quick Start](#-quick-start)** &nbsp;•&nbsp;
**[Security](#-security--compliance)** &nbsp;•&nbsp;
**[Operations](#-deployment--operations)** &nbsp;•&nbsp;
**[Docs](#-documentation-hub)**

</div>

<br />

> **Skills analytics:** training demand and skills gaps by DS division or district, published as privacy-protected totals.

## 📑 Table of Contents

<details open>
<summary><b>Expand / collapse</b></summary>

1. [Overview](#-overview)
2. [At a Glance](#-at-a-glance)
3. [Platform Capabilities](#-platform-capabilities)
4. [Architecture](#-architecture)
5. [Role & Access Model](#-role--access-model)
6. [Technology Stack](#-technology-stack)
7. [Repository Structure](#-repository-structure)
8. [Quick Start](#-quick-start)
9. [Security & Compliance](#-security--compliance)
10. [Quality Engineering](#-quality-engineering)
11. [Deployment & Operations](#-deployment--operations)
12. [Daily Reports & Sync Alerts](#-daily-reports--sync-alerts) · [Feature Flags](#-feature-flags) · [Project Status](#-project-status)
13. [Documentation Hub](#-documentation-hub)
14. [FAQ](#-faq)
15. [Contributing](#-contributing)
16. [License](#-license) · [Contact](#-contact)

</details>

---

## 🎯 Overview

**GRS** lets thousands of field agents capture household and skills data across Sri Lanka — **with or without connectivity** — while district and national administrators monitor progress, data quality and exports in real time, strictly within their authority.

<table>
<tr>
<td width="33%" valign="top">

### 📱 Field App
Flutter · Android 10+

Encrypted offline database, resumable sync, trilingual forms and consent capture — tuned for 2–3 GB RAM devices in direct sunlight.

</td>
<td width="33%" valign="top">

### 🖥️ Web Dashboard
Next.js 16 · React 19

User and credential management, geographic drill-down, imports, duplicate review, reports and secure exports.

</td>
<td width="33%" valign="top">

### ⚙️ Core API
NestJS 11 · Prisma · Postgres

Authentication, scoped authorisation, sync engine, background jobs, audit ledger and an OpenAPI contract.

</td>
</tr>
</table>

### Design principles

| | Principle | In practice |
| :-: | --- | --- |
| 🛡️ | **Never lose a record** | On-device SQLCipher first; idempotent, resumable, conflict-aware sync |
| 🔒 | **Never leak scope** | Authorisation enforced in the API **and** in the database via forced Row-Level Security |
| 🌏 | **Built for the field** | Sinhala · Tamil · English parity, WCAG-AAA text contrast, 48 dp targets, low-motion UI |
| 📈 | **Prove it** | Every milestone task is closed with recorded test and benchmark evidence |

---

## 📊 At a Glance

<div align="center">

| 3 | 7 | 25 | 3 | 54 | 100 % |
| :-: | :-: | :-: | :-: | :-: | :-: |
| **Client surfaces**<br/>mobile · web · API | **Role levels**<br/>L00 → L5 | **Districts**<br/>seeded, trilingual | **Languages**<br/>සිංහල · தமிழ் · English | **Data models**<br/>Prisma schema | **i18n key parity**<br/>enforced in CI |

</div>

<details>
<summary><b>📐 Measured performance (from recorded spike evidence)</b></summary>

<br />

| Measurement | Result | Source |
| --- | --- | --- |
| Argon2id password hash / verify | **34–88 ms / 31–78 ms** (SLA < 500 ms) | M0.4 |
| Bulk generation of 100 credentials | **1.3–2.0 s** (well inside serverless timeout) | M0.4 |
| 5,000,000-row client export (CSV / XLSX) | **612 s / 760 s**, 633 MB / 1,236 MB peak RSS ([details](docs/benchmarks/m7_5m_export.md)) | M7 |
| 50,000-row household export (XLSX) | **0.88 s**, ~56,800 rows/s, 28.5 MB peak heap | M0.9 |
| 3.39 MB / 50,000-row XLSX import parse | **548 ms**, no UI freeze at 60 FPS | M0.7 |
| 4.45 MB JSON payload parse | **16 ms** | M0.3 |
| Local cold boot of API | **1.8 s** | M0.3 |

Full methodology and raw outputs: [`docs/spikes`](docs/spikes) and [`docs/benchmarks`](docs/benchmarks).

</details>

---

## 🧩 Platform Capabilities

<details open>
<summary><b>📱 Mobile — field agents & team leads</b></summary>

<br />

- **Offline-first capture** with an encrypted local database (SQLCipher) and offline cold-start.
- **Download my area** — resumable, paged, strictly scoped to the user's own team (fail-closed).
- **Structured client form** with trilingual labels, live validation (NIC, phone, names, age groups) shared with the server through common test vectors.
- **Statutory consent screen** — data entry is blocked until consent is recorded.
- **Sync transparency** — `Draft → Pending → Synced / Rejected` badges, *My Records*, and a guided **Fix & Resubmit** flow.
- **Duplicate warnings** raised on-device and reconciled server-side.
- **Level 4 tools** — GN-division setup, house entry and selection, bulk team-member creation with one-time credential display, team progress.
- **Resilient networking** — batching, jitter, exponential back-off, `Retry-After`, background sync, user-switch wipe, forced-update gate (HTTP 426).
- **App lock**, OTA update checks, MFA step for privileged roles.
- **House finishing** is sent only after the house's records have reached the server.
- **Visit outcomes & revisits** — record what happened at each house, plan an evening, weekend or weekday return, and get a phone reminder 30 minutes before.
- **Voice input** — on-device speech to text in English, Sinhala and Tamil, reviewed before it enters a field ([details](docs/VOICE_INPUT.md)).
- **Area announcements** — corrections from the SDA on the home screen, with read receipts.
- **GPS verification** — one location fix when a record is created, with no tracking or background location. Saving works without it.
- **Lost-device protection** — remote **lock / wipe** commands from administrators, a daily non-blocking root/tamper signal, and a **fresh sign-in required after 30 days offline** (unsent records are kept on the phone; see [sync merge rules](docs/SYNC_MERGE.md)).
- **Support tools** — scrubbed crash/ANR log with background upload, and an in-app *Report a problem* screen (en/si/ta).

</details>

<details open>
<summary><b>🖥️ Dashboard — administrators & secretaries</b></summary>

<br />

- **Trilingual engine** with complete key parity.
- **Accounts & credentials** — single and bulk creation (chunks of ≤ 100), printable credential slips, formula-injection-safe CSV.
- **Geographic hierarchy** — District → DS Division → GN Division → Field Team, with pilot-area CSV import.
- **Household import** from Excel/CSV through a staging and validation pipeline.
- **Progress, activity and records** monitoring; **duplicate review queue**. A record from outside the reviewer's area shows initials and the last 3 phone digits only.
- **Encrypted web drafts** — unsent data entry is stored in the browser under a per-user key that only the API hands out.
- **Back-checks** — records ranked by rule-based risk with every reason shown, verification rounds with an accuracy estimate (95 % interval) from a random sample, and the most common return reasons with a suggested fix. Ranks records, never agents.
- **Coverage** — totals of households interviewed, to be revisited or not yet visited, with answer rates by time of day.
- **Survey map** — people surveyed by district, DS division and GN division, within the viewer's area.
- **Targets, forecasting & redeployment** (SDA, super admin) — GN deadlines, areas likely to miss them, and suggested agent moves on a boundary map.
- **Skills analytics, pilot forms & area announcements** — training demand, versioned extra questions, and corrections sent to field teams.
- **Reports & exports** — approved by a higher level before they run, watermarked, every download logged; large, retry-safe jobs.
- **SDA module** — planning, programme entries, school and vocational-institute reporting.
- **Security centre** — sessions, MFA enrolment, device visibility.
- **Device security** (administrators) — lock or wipe a phone, command history, root/tamper events and uploaded app crash reports.
- **Audit trail (super admin)** — one chronological feed of everything every user did (actions, record reads, account and client changes, security events, sign-ins), with filters, per-user summaries and CSV export. Personal data is never shown: client edits list changed field *names* only.

</details>

<details open>
<summary><b>⚙️ API — platform services</b></summary>

<br />

- **150+ endpoint policies** in a machine-verified **role × endpoint matrix** ([view](docs/ROLE_ENDPOINT_MATRIX.md)).
- **OpenAPI 3 contract** (`apps/api/openapi/openapi.json`) with generated TypeScript types for the dashboard.
- **Sync engine** — bulk upsert, change feeds, revision guards, keyset pagination, `Idempotency-Key` support.
- **Background jobs on Postgres** (retries, dead-letter, idempotent enqueue) and `pg_cron` summary refresh.
- **Observability** — request IDs, Prometheus metrics, OpenTelemetry tracing, PII-scrubbed structured logs, Sentry.

</details>

### 🧪 Pilot forms

Add questions to the **client** or **household** form without a new app release.

1. A super admin opens **Pilot forms** in the dashboard and saves a draft (yes/no, single choice, multiple choice, number or text).
2. **Start pilot** in up to 25 GN areas. Each form has at most one pilot and one national version.
3. Check the counts on **Reports**, then **Release nationally** or **Stop pilot**.

Published versions never change, and a reused question key must keep its type and option codes, so results stay comparable. Answers are encrypted at rest and need `DATA_ENCRYPTION_KEYS`. Deleting or erasing a client or household removes its answers permanently. Phones cache the forms for offline use.

---

## 🏛 Architecture

### System context

```mermaid
flowchart TB
    subgraph CLIENTS["Clients"]
        direction LR
        M["📱 <b>Flutter Mobile</b><br/>Drift + SQLCipher<br/>Offline queue"]
        D["🖥️ <b>Next.js Dashboard</b><br/>Static export<br/>HttpOnly session cookie"]
    end

    subgraph EDGE["Delivery"]
        direction LR
        CF["Cloudflare<br/>Workers"]
        VC["Vercel Functions<br/>Tokyo · hnd1"]
    end

    subgraph API["NestJS API"]
        direction LR
        AU["🔐 Auth · MFA<br/>Sessions"]
        SY["🔄 Sync engine"]
        DM["🏠 Households · Clients · Visits<br/>Duplicates · Back-checks · SDA"]
        RP["📊 Imports · Reports<br/>Exports · Jobs"]
        OB["📡 Rate limit · Idempotency<br/>Metrics · Tracing"]
    end

    DB[("🗄️ <b>PostgreSQL · Supabase</b><br/>Forced RLS · Triggers<br/>pg_cron · Hash-chained audit")]

    M -->|"HTTPS · JWT"| VC
    D --> CF -->|"HTTPS · JWT"| VC
    VC --> API --> DB

    classDef client fill:#0B1F3A,stroke:#C9A227,color:#fff;
    classDef edge fill:#12315C,stroke:#C9A227,color:#fff;
    classDef svc fill:#102A4C,stroke:#5B7BA8,color:#fff;
    classDef db fill:#1B4332,stroke:#3ECF8E,color:#fff;
    class M,D client
    class CF,VC edge
    class AU,SY,DM,RP,OB svc
    class DB db
```

### Offline sync lifecycle

```mermaid
sequenceDiagram
    autonumber
    actor Agent as Field Agent
    participant App as Mobile App
    participant DB as Encrypted local DB
    participant API as GRS API
    participant PG as PostgreSQL (RLS)

    Agent->>App: Record client + consent (offline)
    App->>DB: Persist as <b>Pending</b>
    Note over App,DB: Works with zero connectivity
    App->>API: POST /sync/push (batch, Idempotency-Key)
    API->>PG: Validate scope · upsert · audit
    alt Accepted
        PG-->>API: OK
        API-->>App: Accepted ids
        App->>DB: Mark <b>Synced</b> (locked)
    else Rejected
        API-->>App: Reason per record
        App->>DB: Mark <b>Rejected</b>
        Agent->>App: Fix & Resubmit
    end
    App->>API: GET /sync/changes (cursor)
    API-->>App: Team changes since cursor
```

### Defence in depth

```mermaid
flowchart LR
    R(["Request"]) --> V["Version gate<br/>426 if outdated"]
    V --> RL["Rate limiter<br/>Postgres-backed"]
    RL --> JW["JWT verify<br/>RS256 / ES256"]
    JW --> PR["Per-request profile check<br/>active · token_version"]
    PR --> RB["Role matrix<br/>+ scope service"]
    RB --> ID["Idempotency<br/>key check"]
    ID --> DBL[("Forced RLS<br/>+ triggers")]
    DBL --> AL["Hash-chained<br/>audit ledger"]
```

---

## 🧑‍💼 Role & Access Model

Seven levels, strict hierarchy: higher levels create and manage lower ones **within their scope only**.

| Level | Role | Typical responsibility | MFA default |
| :-: | --- | --- | :-: |
| **L00** | `super_admin` | National governance, platform configuration, activity ledger | ✅ |
| **L0** | `admin` | Area structure, imports, account administration | ✅ |
| **L1** | `cg` | Hierarchical oversight | ✅ |
| **L2** | `dc` | District oversight | ✅ |
| **L3** | `sda` | DS-division management and SDA reporting | — |
| **L4** | `cdc_secretary` | GN-division setup, houses, team members | — |
| **L5** | `team_member` | Field data entry within own team's houses | — |

> [!NOTE]
> Scope is enforced twice — once by the API's `ScopeService` and again by database policies. A dedicated test harness asserts the two always agree.

---

## 🧰 Technology Stack

| Layer | Technologies |
| --- | --- |
| **API** | NestJS 11 (Express 5) · TypeScript · Prisma 6 · Passport-JWT · Argon2id · class-validator · Swagger/OpenAPI · ExcelJS · PDFKit · Nodemailer |
| **Data** | PostgreSQL (Supabase, pooled) · Row-Level Security · SQL triggers · `pg_cron` · tamper-evident audit ledger |
| **Dashboard** | Next.js 16 App Router (static export) · React 19 · TypeScript · bespoke CSS design system · Lucide · Noto Sans Sinhala / Tamil |
| **Mobile** | Flutter · Riverpod · go_router · Drift · SQLCipher · workmanager · flutter_secure_storage |
| **Shared** | `grs_core` (models, validators, API client) · `grs_ui` (tokens, widgets, trilingual typography) |
| **Observability** | Sentry · OpenTelemetry (OTLP) · Prometheus (`prom-client`) · structured JSON logs |
| **Quality** | Jest · fast-check · flutter_test + goldens · k6 · ESLint · Prettier · gitleaks · Dependabot |
| **Delivery** | Vercel · Cloudflare Workers · Supabase · GitHub Releases (APK OTA) |

---

## 🗂 Repository Structure

```text
GRS/
├── apps/
│   ├── api/                NestJS API · Prisma schema · SQL migrations · OpenAPI contract
│   │   └── src/            auth · accounts · sync · households · clients · duplicates
│   │                       areas · lookups · imports · sda · stats · jobs · back-checks · visits · …
│   ├── mobile/             Flutter field app (Android-first)
│   │   └── lib/            screens · providers · services · data/local · l10n (en · si · ta)
│   └── dashboard/          Next.js admin dashboard (static export)
├── packages/
│   ├── grs_core/           Shared Dart: models · validators · API client · dd_campaign module
│   └── grs_ui/             Shared Flutter design system
├── docs/                   Decisions · evidence log · runbooks · security · privacy · design
├── scripts/                CI runner · release · migrations · key generation · security scan
├── tests/                  k6 load tests
└── .github/                Release, security, backup and restore-verification workflows
```

---

## ⚡ Quick Start

> [!IMPORTANT]
> **Prerequisites:** Node.js 22.x · pnpm 9.15.9 (`corepack enable`) · Flutter stable (Dart ≥ 3.10.3) · a Supabase (PostgreSQL) project · Android SDK for mobile builds.

### 1 · Install

```bash
git clone https://github.com/Umesh080797668/GRS.git
cd GRS
corepack enable
pnpm install --frozen-lockfile
```

### 2 · Configure

```bash
cp .env.example                  apps/api/.env
cp apps/dashboard/.env.example   apps/dashboard/.env.local
cp apps/mobile/.env.example      apps/mobile/.env

# Generate JWT signing keys, field-encryption keys, blind-index key and metrics token
node scripts/generate-security-keys.cjs
```

<details>
<summary><b>🔑 Environment reference</b> — full list in <code>.env.example</code></summary>

<br />

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Supabase **transaction pooler** (port 6543, `pgbouncer=true`) — runtime |
| `DIRECT_URL` | Direct/session connection — Prisma migrations only |
| `JWT_SIGNING_KEY` · `JWT_ALGORITHM` · `JWT_SIGNING_KID` | Asymmetric token signing and rotation |
| `JWT_ACCESS_EXPIRES_IN` · `JWT_REFRESH_EXPIRES_IN` | Defaults `15m` / `30d` |
| `DATA_ENCRYPTION_KEYS` · `BLIND_INDEX_KEY` | Envelope field encryption and searchable blind index. `BLIND_INDEX_KEY` also derives the web draft key (falls back to the JWT secret), so changing it makes saved drafts unreadable |
| `MFA_ENFORCEMENT` · `MFA_REQUIRED_ROLES` | `hard` \| `soft` \| `off`; privileged roles |
| `SUPABASE_SERVICE_ROLE_KEY` | **Server-only.** Never ship to a client |
| `SMTP_*` · `EMAIL_FROM` | Verification and password-reset email |
| `CORS_ORIGINS` | Comma-separated allowed origins |
| `RATE_LIMIT_*` · `SYNC_*` | Throttling and sync pacing |
| `SENTRY_DSN` · `OTEL_EXPORTER_OTLP_ENDPOINT` · `METRICS_TOKEN` | Observability |
| `NEXT_PUBLIC_API_BASE_URL` | Dashboard → API for local dev (`http://localhost:3000`). **Leave unset in production**: the dashboard then calls `/v1/*` on its own origin and the Worker proxies it (`API_ORIGIN` in `apps/dashboard/wrangler.jsonc`) |
| `API_BASE_URL` | Mobile → API |

</details>

### 3 · Prepare the database

```bash
pnpm --filter api exec prisma generate
node scripts/check-migrations.mjs --from 17     # migration safety lint

# Apply every SQL migration (01 → 43) in numeric order
for f in apps/api/prisma/migrations/*.sql; do
  psql "$DIRECT_URL" -v ON_ERROR_STOP=1 -f "$f" || break
done

node scripts/seed_districts.cjs                 # 25 official districts (si · ta · en)
```

> Export `DIRECT_URL` in your shell first. For an existing database, apply only the migrations it does not have yet. Do not wrap migration `19` in a transaction (it builds indexes `CONCURRENTLY`). For a throw-away local database, use `scripts/local-test-db.sh`.

### 4 · Run

```bash
pnpm --filter api start:dev                                   # API
cd apps/dashboard && pnpm dev                                 # Dashboard
cd apps/mobile && flutter pub get \
  && flutter run --dart-define-from-file=.env                 # Mobile
```

### Command reference

| Command | Purpose |
| --- | --- |
| `pnpm lint` | Lint the API |
| `pnpm test` | API unit tests |
| `pnpm build` | Build the API |
| `pnpm ci:local` | **Full local quality gate** (`scripts/ci.sh`) |
| `pnpm mobile:build` | Release APK |
| `pnpm release` | Release helper |
| `pnpm --filter api test:real-db` | Real-database suites (RLS, triggers, sync, auth) |
| `pnpm --filter dashboard gen:api-types` | Regenerate typed API client from OpenAPI |

---

## 🔐 Security & Compliance

Security is tracked item-by-item in [`docs/SECURITY_HARDENING.md`](docs/SECURITY_HARDENING.md) with honest status labels.

| Domain | Controls |
| --- | --- |
| **Identity** | Argon2id · ID-or-email login with uniform failure semantics · progressive lockout · breached-password check (k-anonymity) · new-device alerts · session management |
| **Tokens** | RS256/ES256 JWT with `kid` rotation and pinned algorithms · refresh-token rotation with **reuse detection** · HttpOnly cookie for web |
| **MFA** | TOTP + recovery codes · staged `soft → hard` rollout |
| **Authorisation** | Role × endpoint matrix · hierarchical scope service · **Row-Level Security** on every table, forced on sensitive ones · fail-closed area downloads |
| **Data protection** | SQLCipher on device · envelope field encryption + blind index · recursive PII scrubbing for logs and Sentry |
| **Integrity** | Immutable-column triggers · **hash-chained, append-only audit ledger** · per-request **user action log** with a super-admin viewer (reads of the audit trail are themselves logged) |
| **Abuse resistance** | Global Postgres-backed rate limiter · `Idempotency-Key` on writes · app version gate |
| **Supply chain** | Pinned action SHAs · Dependabot · gitleaks · dependency and static scanning |
| **Location** | One fix per new record, used only to choose back-checks; coordinates are never returned by any endpoint or export ([policy](docs/privacy/gps-verification.md)) |
| **Privacy** | Retention policy and data-subject-request procedures ([`docs/privacy`](docs/privacy)) |

> [!WARNING]
> **Reporting a vulnerability:** do not open a public issue. Contact the maintainers privately ([Contact](#-contact)). Pen-test scope: [`docs/security/pentest-scope.md`](docs/security/pentest-scope.md).

> [!NOTE]
> Items marked *Foundation* in the hardening document (field-level encryption of additional columns, DB-side scope helper, retention/erasure) are implemented but need a deployment or legal decision before they are fully active.

---

## ✅ Quality Engineering

```bash
pnpm ci:local
```

| Gate | What it proves |
| --- | --- |
| **API unit + authorisation matrix** | Every role × endpoint combination behaves as documented |
| **Real-database suites** | RLS parity with the API, triggers, sync, auth flows against live PostgreSQL |
| **Property-based tests** | Sync crash-safety and validator invariants (fast-check) |
| **Flutter analyze / test / goldens** | Static analysis plus pixel-level checks with bundled Sinhala and Tamil fonts |
| **Device test** | SQLCipher linkage, ciphertext on disk, wrong-key rejection on a physical Android device |
| **Trilingual parity** | Every string exists in `en`, `si`, `ta` |
| **5-layer traceability** | DB → DTO → Dart model → form widget → export column for all fields |
| **Load** | k6 sync scenario in `tests/load/` |

> [!NOTE]
> The main CI workflow runs locally by design (`scripts/ci.sh`); hosted runs are disabled. APK release, security, backup and restore-verification workflows are in [`.github/workflows`](.github/workflows).

---

## 🚢 Deployment & Operations

| Component | Target | Notes |
| --- | --- | --- |
| **API** | Vercel | Deployment root `apps/api`; function region `hnd1` beside the database pooler |
| **Dashboard** | Cloudflare Workers (static assets + `/v1/*` proxy) | Root `apps/dashboard` · build `pnpm build` · deploy `wrangler deploy` · output `out/` · SPA fallback and CSP headers generated at build. The Worker (`worker/index.mjs`) proxies `/v1/*` to the API so the refresh cookie stays first-party — see [web session cookie](docs/runbooks/web-session-cookie.md) |
| **Database** | Supabase PostgreSQL | Pooler for runtime, direct URL for migrations |
| **Android** | GitHub Releases (OTA) | `release-apk.yml` on version tags |

**Recommended rollout:** back up → migrate → load secrets → deploy **API first**, then dashboard → enable MFA in `soft`, then `hard`.

<details>
<summary><b>📘 Operational runbooks</b></summary>

<br />

| Runbook | Covers |
| --- | --- |
| [Backup & restore](docs/runbooks/backup-restore.md) | Backups, PITR options, restore drill, RPO/RTO |
| [Key rotation](docs/runbooks/key-rotation.md) | JWT and encryption key lifecycle |
| [MFA rollout](docs/runbooks/mfa-rollout.md) | Staged enforcement |
| [RLS defence in depth](docs/runbooks/rls-defense-in-depth.md) | Database-side scope |
| [Zero-downtime migrations](docs/runbooks/zero-downtime-migrations.md) | Expand / contract |
| [Observability](docs/runbooks/observability.md) | Metrics, tracing, probes |
| [Audit ledger](docs/runbooks/audit-ledger.md) | Tamper-evident trail |
| [Scale rollout](docs/runbooks/scale-rollout.md) | Capacity and rollout |
| [Credential re-issue](docs/runbooks/reissue-credentials.md) | Lost-credential handling |
| [APK release](docs/runbooks/release-apk.md) | Android release flow |
| [Web session cookie](docs/runbooks/web-session-cookie.md) | Keeping web users signed in |
| [Export approval](docs/runbooks/export-approval.md) | Who approves exports, the worker, download log |
| [Field encryption](docs/runbooks/field-encryption.md) | Enabling and backfilling encrypted columns |
| [Audit trail](docs/runbooks/audit-trail.md) | User action log and its settings |
| [Cache engine](docs/runbooks/cache-engine.md) | In-memory and shared cache |
| [Device fleet health](docs/runbooks/device-health.md) | Silent, stuck and outdated phones, alerts and set-up |
| [Training mode](docs/runbooks/training-mode.md) | Shared practice database: setup, dates, reset, cleanup, accounts |

</details>

---

## 📬 Daily Reports & Sync Alerts

Off by default. Set these on the API (SMTP must also be configured):

| Variable | Default | Purpose |
| --- | --- | --- |
| `DEVICE_ALERTS_ENABLED` | unset (off) | `true` emails support about silent, stuck and outdated phones |
| `DAILY_REPORTS_ENABLED` | unset (off) | `true` turns on both emails |
| `SYNC_ALERT_THRESHOLD` | `20` | Rejected records in one hour, per area, that trigger an alert |

- **Daily summary:** after 07:00 Sri Lanka time, active DS (`sda`) and district (`dc`) users with an email get the previous day's households, people and rejected records for their own area.
- **Sync alert:** sent with rejection counts by error code, at most once every 6 hours per area. A record retried by a phone counts once.
- Emails carry totals and error codes only, never citizen fields.
- **Limits:** checks run when the API receives requests (about every 10 minutes), so an idle API sends nothing. A failed email is logged and not retried. Failures that never reach the server, such as a phone with no network, are not counted.

---

## 🚦 Feature Flags

A Super Admin can switch features off from **Platform Lock → Features** (`PATCH /v1/config/features`). Everything is on by default.

| Flag | When off, the API refuses | Dashboard |
| --- | --- | --- |
| Exports | Requesting, approving and downloading an export | Export and download buttons are hidden |
| Household imports | Import preview and confirm | The import page shows a notice |
| One extra-question form | Nothing; it leaves `/v1/forms/active` | The form is no longer offered for entry |

- Every change needs a reason (5–255 characters) and is recorded in the audit trail as `feature_flag_changed`.
- **Captured records are never blocked.** Sync and answer uploads ignore these flags.
- The mobile app has no export, import or extra-question screens, so it needs no change.
- **Limits:** open dashboard pages pick up a change on reload. Download links already issued work until they expire (15 minutes). Files the browser builds itself from on-screen data, such as the SDA report, are not covered.

---

## 🧪 Training Mode

Turn on **Training mode** on the sign-in screen to practise with invented census data. All trainees share one
temporary database, separate from live, which is open only during the annual training dates. A daily job fills it,
resets it and empties it afterwards, and training audit logs are kept apart from live ones. Setup and practice
accounts: [training mode runbook](docs/runbooks/training-mode.md).

## 🗺 Project Status

**Overall delivery:** 8 of 8 milestones signed off

`█████████████████████████` &nbsp;**M0 → M7 complete**

| Milestone | Scope | Status |
| --- | --- | :-: |
| **M0** | Foundation and technical spikes | ✅ Done |
| **M1** | Backend foundation — schema, RLS, auth, accounts, areas, stats | ✅ Done |
| **M2** | Mobile core & data entry | ✅ Done |
| **M3** | Sync engine | ✅ Done |
| **M4** | Level 4 features & pilot readiness | ✅ Done |
| **M5** | District & national web dashboard | ✅ Done |
| **M6** | Duplicate detection | ✅ Done |
| **M7** | Reports & exports | ✅ Done |

Evidence for every task (commands, counts, benchmarks) lives in [`docs/PROGRESS.md`](docs/PROGRESS.md).

---

## 📚 Documentation Hub

| | Document | Description |
| :-: | --- | --- |
| 🧭 | [Decisions](docs/DECISIONS.md) | Owner decisions and accepted defaults |
| ❓ | [Open questions](docs/OPEN-QUESTIONS.md) | Items awaiting clarification |
| 📈 | [Progress & evidence](docs/PROGRESS.md) | Per-task verification log |
| 🛂 | [Role × endpoint matrix](docs/ROLE_ENDPOINT_MATRIX.md) | Generated authorisation audit |
| 🔐 | [Security hardening](docs/SECURITY_HARDENING.md) | Controls, status and rollout order |
| 📍 | [GPS verification](docs/privacy/gps-verification.md) | What location is used for, and its limits |
| 🔎 | [Record risk ranking](docs/record-risk-ranking.md) | Back-check scoring, rounds and accuracy estimate |
| 📝 | [Changelog](CHANGELOG.md) | Unreleased changes and migration notes |
| 🎨 | [Design system](docs/design/DESIGN.md) | Tokens, typography, UX principles |
| 🌐 | [Lookups](docs/lookups.md) | Trilingual reference values |
| 🔌 | [API versioning](docs/api/versioning-and-deprecation.md) | Contract and deprecation policy |
| 🎙️ | [Voice input](docs/VOICE_INPUT.md) | Offline models, builds and limits |
| 🧾 | [Privacy](docs/privacy) | Retention and data-subject requests |
| 🧪 | [Benchmarks](docs/benchmarks) | Performance evidence |
| 📘 | [Blueprint & build plan](docs/sources) | Source requirements |
| 🏛️ | [Architecture](docs/ARCHITECTURE.md) | Components, trust boundaries and data flows |
| 🔁 | [Sync merge rules](docs/SYNC_MERGE.md) | What wins when a phone and the server differ |
| 🌍 | [Environments](docs/infrastructure/environments.md) | Local and production setup |
| 📱 | [Mobile hardening](docs/security/mobile-hardening.md) | Device protection and update channel |
| 📌 | [Certificate pins](docs/security/pins.md) | Pinned CA record |
| 🧱 | [Large services](docs/refactoring/large-services.md) | How the large API services were split |
| 📦 | [Mobile flavours](FLAVORS.md) | Per-role app builds |
| 🤝 | [Contributing](CONTRIBUTING.md) · [Security policy](SECURITY.md) | Workflow and vulnerability reporting |

---

## 🙋 FAQ

<details>
<summary><b>Why does the dashboard ship as a static export?</b></summary>
<br />
It runs with no server of its own, so hosting is simple, fast and cheap. All data access goes through the API with short-lived tokens, and the refresh token is kept in an HttpOnly cookie.
</details>

<details>
<summary><b>Why am I signed out when I refresh the dashboard?</b></summary>
<br />
The access token lives only in memory; after a reload the dashboard gets a new one using the HttpOnly <code>SameSite=Strict</code> refresh cookie. If the dashboard and the API are on different sites (for example <code>*.workers.dev</code> and <code>*.vercel.app</code>) the browser never sends that cookie and you are signed out on every reload. Serve the API under the dashboard's origin (the bundled Cloudflare Worker proxy does this) or put both on one registrable domain. Details: <a href="docs/runbooks/web-session-cookie.md">web session cookie runbook</a>. The mobile app is not affected; it keeps its refresh token in secure storage.
</details>

<details>
<summary><b>Why is server-side PDF generation not used for Sinhala and Tamil?</b></summary>
<br />
PDFKit mis-shaped complex conjuncts in testing (evidence in <code>docs/spikes/s3_evidence</code>). Printable output uses the browser's print engine, which shapes them correctly, and Excel is the primary export format.
</details>

<details>
<summary><b>Can a field agent see another team's data?</b></summary>
<br />
No. Area downloads fail closed for unassigned users, and the API and database policies are tested against each other for agreement.
</details>

<details>
<summary><b>What happens if an agent's app is out of date?</b></summary>
<br />
The version gate returns HTTP 426 with a download URL, so outdated builds cannot push data.
</details>

---

## 🤝 Contributing

This is a proprietary, access-controlled codebase; contributions are by invitation.

1. Branch from `main` using `feat/…`, `fix/…` or `chore/…`.
2. Update [`docs/traceability.csv`](docs/traceability.csv) whenever a data field changes.
3. Run `pnpm ci:local`; it must be green before review.
4. Never commit secrets — production values belong in the deployment secret manager.
5. Follow [expand / contract](docs/runbooks/zero-downtime-migrations.md) for every schema change.

---

## 📄 License

© 2026 **Zyntrix Systems**. All rights reserved. This software is proprietary and confidential. No licence is granted to copy, modify, distribute or use it without prior written permission.

---

## 📬 Contact

<div align="center">

<img src="apps/dashboard/public/zyntrix_diamond.png" alt="Zyntrix Systems" width="64" />

**Zyntrix Systems**
*Where Data Becomes Decisions*

[umeshbandara08@gmail.com](mailto:umeshbandara08@gmail.com)

<sub>Built with care for the field teams who make national data possible.</sub>

</div>
