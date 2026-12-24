# Security Policy

GRS handles personal data for a national census programme. We take vulnerability reports seriously and ask that you
follow the process below so that field teams and citizens stay protected.

## Supported versions

| Component | Supported |
| --- | --- |
| API (`apps/api`) — `main` branch and the currently deployed release | ✅ |
| Dashboard (`apps/dashboard`) — `main` branch and the currently deployed release | ✅ |
| Mobile app — the latest release **and** any release at or above `min_supported_version` (see `app_releases`) | ✅ |
| Older mobile builds below `min_supported_version` | ❌ (blocked by the HTTP 426 version gate) |

## Reporting a vulnerability

**Please do not open a public GitHub issue, discussion or pull request for security problems.**

1. Use GitHub's private reporting: **Security → Report a vulnerability** on this repository
   (<https://github.com/Umesh080797668/GRS/security/advisories/new>), **or**
2. Email **umeshbandara08@gmail.com** with the subject line `GRS SECURITY`.

Please include:

- A description of the issue and its impact (what data or capability is exposed, and to whom).
- Steps to reproduce, or a proof of concept. Use **synthetic data only**.
- The affected component, version or commit, and your environment.
- Whether the issue is already public or has a disclosure deadline.

### What to expect

| Step | Target |
| --- | --- |
| Acknowledgement of your report | within **3 business days** |
| Initial triage and severity rating | within **7 days** |
| Fix or mitigation plan for High / Critical issues | within **30 days** |
| Public advisory (where appropriate) | after a fix is deployed and field devices have had time to update |

We will keep you informed, credit you if you wish, and coordinate disclosure timing with you.

## Scope

In scope: the API, the dashboard, the mobile app, database policies/migrations, CI/CD configuration and the
update channel (release metadata, APK distribution).

High-value areas: authentication and session handling, role/scope enforcement (API **and** Row-Level Security),
the sync engine, export/import pipelines, and the APK update path.

Out of scope: denial-of-service via volumetric traffic, social engineering of staff or field agents, physical attacks,
findings that need a rooted device **and** unlimited local access, and third-party services (Supabase, Vercel,
Cloudflare, GitHub) except where our configuration of them is at fault. See also
[`docs/security/pentest-scope.md`](docs/security/pentest-scope.md).

## Safe-harbour

If you act in good faith — avoid privacy violations, data destruction and service disruption, only test against
accounts and data you own or that were created for testing, and report promptly — we will not pursue legal action
and will treat your research as authorised.

## Hardening status

Controls, their implementation status and the rollout order are tracked in
[`docs/SECURITY_HARDENING.md`](docs/SECURITY_HARDENING.md). Mobile hardening follow-ups are tracked in
[`docs/security/mobile-hardening.md`](docs/security/mobile-hardening.md).

## Handling secrets

- Never commit secrets; `gitleaks` runs in CI (`.gitleaks.toml`).
- If you find a credential in the repository or its history, report it privately as above so it can be rotated
  before the report becomes visible.
