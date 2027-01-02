# Training mode (sandbox)

A separate copy of GRS for practice, holding invented data only. It has its own database, API, dashboard and
Android app. Nothing done there reaches production.

## What protects production

| Risk | Protection |
|---|---|
| Training API pointed at the live database | It starts only on a database that carries the training marker. |
| Live API pointed at the training database | It refuses to start on a marked database. |
| Reset run against the live database | Needs `APP_ENV=training` and the marker. The marker can only be added to a database with no accounts and no households. |
| A token used on the other system | Training tokens carry their own issuer, and each side rejects the other's. Use separate keys as well. |
| Real email from practice | The training API never connects to a mail server. |
| Training app talking to the live API | The build fails without its own `API_BASE_URL`, or if it is the live one. |

## Set up once

1. **Database.** Create a second project (its own Supabase project, so storage is separate too). Apply every file in
   `apps/api/prisma/migrations` in order, as for production.
2. **Secrets.** Generate new ones with `node scripts/generate-security-keys.cjs`. Do not copy any production value.
3. **API.** Deploy `apps/api` as a second project with `APP_ENV=training`, `MFA_ENFORCEMENT=off`, the training
   `DATABASE_URL`, `DIRECT_URL`, Supabase keys, signing and encryption keys, and `CORS_ORIGINS` for the training
   dashboard. SMTP settings are not needed.
4. **First seed** (the API will not start before this). Name the database to confirm it; on Supabase it is `postgres`.

   ```bash
   APP_ENV=training DIRECT_URL=... TRAINING_PASSWORD='at least 12 characters' \
     pnpm --filter api training:reset --init=postgres
   ```

5. **Nightly reset.** Set the repository variable `ENABLE_TRAINING_RESET=true` and the secrets `TRAINING_DIRECT_URL`
   and `TRAINING_PASSWORD` (`.github/workflows/training-reset.yml`). Any other external cron can run the same command
   without `--init`.
6. **Dashboard.** Put the training API host in `env.training` in `apps/dashboard/wrangler.jsonc`, then:

   ```bash
   cd apps/dashboard
   NEXT_PUBLIC_APP_ENV=training NEXT_PUBLIC_API_BASE_URL= pnpm build
   pnpm exec wrangler deploy --env training
   ```

7. **Android app.** Pins are per host: get the training host's value with `scripts/export-pinned-ca.sh <host>`.

   ```bash
   cd apps/mobile
   scripts/build_flavors.sh full --dart-define=APP_ENV=training \
     --dart-define=API_BASE_URL=https://<training API> --dart-define=PINNED_CA_PEM_B64=<value>
   ```

   The APK is `build/dist/grs-full-training.apk`. Its application ID is `lk.gov.grs.mobile.training`, so it installs
   beside the live app. It does not update itself; install a new APK by hand. Do not publish it as a release.

## Practice accounts

The password for all of them is `TRAINING_PASSWORD`.

| User code | Role | Sign in on |
|---|---|---|
| GRS0000000001 | super_admin | dashboard |
| GRS0000000002 | admin | dashboard |
| GRS0000000003 | cg | dashboard |
| GRS0000000004 | dc | dashboard, app |
| GRS0000000005 | sda | dashboard, app |
| GRS0000000006 | cdc_secretary | dashboard, app |
| GRS0000000007 | team_member | app |

The seed has one district, one DS division, one GN division, one team, 20 houses and 10 people.

## Check after deploying

- A production account cannot sign in on training.
- A training access token is refused by the production API.
- `pnpm --filter api training:reset` with the production `DIRECT_URL` is refused.

## Not covered

- iOS has no separate training build.
- Files already in the training storage bucket are not deleted by the reset.
