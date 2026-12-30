# GRS Civic Web Dashboard (Next.js 16 + Cloudflare Workers)

The national administrative and monitoring web dashboard for the **Door-to-Door National Skills Census 2026** (දොරින් දොර කුසලතා සංගණනය 2026 / வீடு வீடாக திறன் பிரச்சாரம் 2026).

Built with **Next.js 16 App Router**, **React 19**, **TypeScript**, and modern **Vanilla CSS** design system. Exported as static files and served by **Cloudflare Workers**, which also proxies `/v1/*` to the API.

---

## 🚀 Cloudflare Workers Deployment Guide

### 1. Build & Project Configuration
| Setting | Value |
|---|---|
| **Root directory** | `apps/dashboard` |
| **Build command** | `pnpm build` |
| **Build output directory** | `out` |
| **Deploy command** | `npx wrangler deploy` |

[`wrangler.jsonc`](./wrangler.jsonc) serves `out/` as static assets and runs [`worker/index.mjs`](./worker/index.mjs) for `/v1/*`. Set `API_ORIGIN` there to the API host (no trailing slash).

### 2. Environment Variables
Configure the following in the Cloudflare build settings:

| Variable | Recommended Production Value | Description |
|---|---|---|
| **`NEXT_PUBLIC_API_BASE_URL`** | *(do not set; delete it if present)* | Leave UNSET so the dashboard calls the API same-origin through the Worker proxy. A different-site API makes the `SameSite=Strict` refresh cookie unusable and signs users out on every page reload. |
| **`NODE_VERSION`** | `22` | Node runtime for the build step (matches `.nvmrc`) |

### 3. Client Routing & Headers
- `not_found_handling: "single-page-application"` in `wrangler.jsonc` serves the app for unknown paths, so reloads and deep links (e.g. `/progress`, `/users`, `/houses`) work.
- Caching and security headers are declared in `public/_headers` and exported into `out/_headers`.

---

## 🛠 Local Development

### Prerequisites
- Node.js `22.x` (see [`.nvmrc`](../../.nvmrc))
- `pnpm` (`npm install -g pnpm`)

### Running Locally
```bash
# Navigate to dashboard app
cd apps/dashboard

# Install dependencies
pnpm install

# Start development server on http://localhost:3000
pnpm dev
```

### Building & Testing Static Export
```bash
# Generate production static export in apps/dashboard/out
pnpm build

# Test static bundle locally using serve
npx -y serve out -p 8080
```

---

## 🌟 Key Capabilities

1. **Trilingual Language Engine (M5.1):** 100% key parity across Sinhala (සිංහල), Tamil (தமிழ்), and English.
2. **User Management & Credential Slips (M5.2):** Single and bulk account creation (≤ 100 chunked), in-browser credential slip printing (`@media print`), and formula-injection safe CSV exports (escaped `=,+,-,@`).
3. **Geographic Hierarchy & Pilot Area Import (M5.3):** Multi-level drill-down (Districts → DS Divisions → GN Divisions → Field Teams) and pilot area CSV bulk creation.
4. **Excel/CSV Household Import (M5.4):** 4.5 MB cap check, client-side row validation, valid-only commit, and sanitized error report CSV.
5. **Survey Records & Supervisor Audit (M5.5):** Keyset cursor-paged inspection table with mandatory correction reason audit logging.
6. **Live Progress Dashboard (M5.6):** Materialized SQL aggregation KPIs with `refreshed_at` timestamps and on-demand refresh.
7. **Sync Health Monitor (M5.7):** Real-time tracking of field teams with pending or unaggregated sync data.
8. **Online Admin Data Entry (M5.8):** Direct paper form entry (DD/S/001 & DD/S/002) with Decision C19 administrative safety gates.
9. **Civic Typography & XLSX Benchmark (Spike S5):** Live specimen for Noto Sans fonts and in-browser 3.39 MB spreadsheet processing.
10. **Survey Map:** District → DS → GN drill-down of people surveyed, on the Progress page. Boundaries are in `public/geo`.
11. **Coverage, Forecasting & Redeployment:** Household coverage, GN deadlines, at-risk areas and suggested agent moves.
12. **Skills, Pilot Forms & Announcements:** Skills demand analytics, versioned extra questions and area corrections.
13. **Back-checks:** records ranked by rule-based risk, verification rounds and return reasons.
14. **Device Security & Audit Trail:** remote lock/wipe and crash reports (administrators); activity log (super admin).
15. **SDA Module:** planning, activities, upcoming programmes and the Sampath Pethikada update form.
16. **Encrypted Web Drafts:** unsent data entry is AES-GCM encrypted in the browser with a per-user key from the API.
