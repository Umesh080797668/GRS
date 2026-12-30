# Environments & Infrastructure Inventory

Purpose: make every environment **reproducible from this document and the repository** instead of from memory. There is
no Terraform/Pulumi today; the platform is small enough that a written inventory + validation scripts + container
image is the proportionate answer. Revisit infrastructure-as-code when a second environment or second engineer arrives.

## 1. Inventory

| Concern | Provider | Configuration lives in | Secrets live in |
| --- | --- | --- | --- |
| API runtime | Vercel (region `hnd1`) | `apps/api/vercel.json`, project settings (root dir `apps/api`) | Vercel env vars |
| Dashboard | Cloudflare Workers | `apps/dashboard/public/_headers`, `scripts/generate-csp.cjs`, project settings (root `apps/dashboard`, build `pnpm build`, output `out/`) | Cloudflare env (only `NEXT_PUBLIC_*`, none secret) |
| Database | Supabase PostgreSQL (Tokyo) | `apps/api/prisma/schema.prisma`, `apps/api/prisma/migrations/*.sql` | Supabase dashboard |
| Object storage | Supabase Storage — private bucket `grs-exports` | created on demand by `ExportStorageService` (it verifies/creates the bucket) | service-role key (server only) |
| Scheduled jobs | `pg_cron` in the database | `apps/api/prisma/migrations/04_cron.sql` | n/a |
| Mobile distribution | GitHub Releases | `.github/workflows/release-apk.yml` | GitHub Actions secrets |
| Backups | GitHub Actions + encrypted dump | `.github/workflows/nightly-backup.yml`, `restore-verify.yml` | GitHub Actions secrets |
| Dependency updates | Dependabot | `.github/dependabot.yml` | n/a |
| Error reporting | Sentry (API) | `SENTRY_DSN` | env |
| Container image | any OCI runtime | `apps/api/Dockerfile`, `docker-compose.yml` | env file / secret manager |

### GitHub Actions secrets referenced by workflows

`ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`,
`RELEASE_SECRET`, `BACKEND_URL`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `DIRECT_URL`, `BACKUP_ENCRYPTION_KEY`.
Repository variables: `ENABLE_HOSTED_CI`, `BACKUP_UPLOAD_ARTIFACT`.

> The Android signing keystore currently lives in GitHub Actions secrets. See
> [`docs/security/mobile-hardening.md`](../security/mobile-hardening.md#4-apk-update-channel) for why and what to change.

## 2. Bootstrap a new environment

1. **Database** — create a Supabase project (Tokyo). Note the pooler (6543) and direct (5432) connection strings.
2. **Secrets** — `node scripts/generate-security-keys.cjs` (JWT key pair, encryption keys, blind-index key, metrics token).
   Store them in the platform secret manager, not in files.
3. **Env file** — copy `.env.example`, fill in values, then validate:
   ```bash
   node scripts/check-env.cjs apps/api/.env                 # structure, placeholders
   node scripts/check-env.cjs apps/api/.env --production    # + production-only rules
   ```
4. **Schema** — from the repo root: `pnpm --filter api exec prisma generate`, then
   `node scripts/apply_migrations.cjs` and `node scripts/check-migrations.mjs`.
5. **Seed** — `node scripts/seed_districts.cjs` (25 districts, trilingual).
6. **First account** — create the initial `super_admin`. **Gap:** there is no scripted or documented bootstrap for this
   today (the credential runbook only covers re-issuing existing accounts). Until a `scripts/create-super-admin` command
   exists, copy the procedure from whoever created the current production account, and write it down here.
7. **API** — deploy to Vercel (root `apps/api`) *or* run the container:
   ```bash
   docker compose up --build api
   curl -fsS http://localhost:3000/health/ready
   ```
8. **Dashboard** — deploy to Cloudflare Workers (`wrangler deploy`) with `API_ORIGIN` in
   `apps/dashboard/wrangler.jsonc` pointing at the API and `NEXT_PUBLIC_API_BASE_URL` unset; set `CORS_ORIGINS` on the
   API to the dashboard origin ([why](../runbooks/web-session-cookie.md)).
9. **Mobile** — build with `--dart-define-from-file` pointing at the new API; register the release via
   `POST /v1/releases` ([runbook](../runbooks/release-apk.md)).
10. **Security rollout** — enable MFA in `soft`, then `hard` ([runbook](../runbooks/mfa-rollout.md)); verify backups with
    the restore drill ([runbook](../runbooks/backup-restore.md)).

## 3. Environment matrix

| Setting | Local | Staging | Production |
| --- | --- | --- | --- |
| `NODE_ENV` | `development` | `production` | `production` |
| Database | Supabase dev project or `local-db` profile | separate Supabase project | production project |
| `MFA_ENFORCEMENT` | `soft`/`off` | `soft` → `hard` | `hard` |
| `RATE_LIMIT_ENABLED` | `true` | `true` | `true` |
| `CORS_ORIGINS` | localhost origins | staging dashboard origin | production dashboard origin only |
| SMTP | Mailtrap sandbox | real provider, test domain | real provider |
| Sentry / OTLP | optional | enabled | enabled |

## 4. When to adopt infrastructure-as-code

Adopt Terraform (or Pulumi) when **any** of these becomes true: a second engineer needs to create environments,
a staging environment must be rebuilt regularly, or compliance requires reviewable infrastructure changes. Start with the
resources that are hardest to recreate from memory: Cloudflare Workers project and headers, Vercel project settings,
GitHub repository settings (branch protection, required secrets) and Supabase project configuration.
