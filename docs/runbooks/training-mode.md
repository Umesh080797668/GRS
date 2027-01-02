# Training mode

Practice with invented data on the same API, database, dashboard and app. Users turn on **Training mode** on the
sign-in screen. A permanent banner shows while they are in it.

## How it is kept apart

| Risk | Protection |
|---|---|
| Training reads or writes live rows | Practice data is in the `training` schema, used through its own database role, `grs_training`, which has no rights on live tables. |
| Wrong connection string for training | The API and the reset refuse a connection that can read `public.profiles`. |
| A token used in the other mode | Tokens name their mode and are rejected in the other one. |
| Training asked for but not set up | The request is refused (503). It never falls back to live data. |
| Cached results mixing | Training requests do not use the cache. |
| Real email from practice | Nothing is sent in training mode. |

Training shares the database server with live work, so heavy practice sessions use the same capacity.

## Set up

1. Create the schema (a copy of the live structure, with no rows). Needs `psql` and `pg_dump` at least as new as the
   server. `DIRECT_URL` is the normal owner connection.

   ```bash
   DIRECT_URL=... TRAINING_DB_PASSWORD='a new long password' scripts/setup-training-schema.sh
   ```

2. Set `TRAINING_DATABASE_URL` on the API: the same host and database as `DATABASE_URL`, with user `grs_training` and
   that password (on the Supabase pooler the user is `grs_training.<project ref>`). Redeploy.
3. Fill it:

   ```bash
   TRAINING_DATABASE_URL=... TRAINING_PASSWORD='at least 12 characters' pnpm --filter api training:reset
   ```

4. Deploy the dashboard and release the app as usual.
5. Nightly reset: set the repository variable `ENABLE_TRAINING_RESET=true` and the secrets `TRAINING_DATABASE_URL`
   and `TRAINING_PASSWORD`.

## After every database migration

Run steps 1 and 3 again. This replaces the training schema with a copy of the new structure.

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

These codes exist only in training. The same code in live mode is a different account.

## Limits

- Two-step verification is off in training.
- Large exports that need the separate export worker, and scheduled reports, run for live data only.
- Signing in to one mode in a browser signs that browser out of the other.
- Export files from training go to the same storage bucket as live ones.
