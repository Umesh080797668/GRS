# Training mode

Practice with invented data on the same API, dashboard and app, with **a separate database for each training
environment** (for example one per district or per training batch). Users turn on **Training mode** on the sign-in
screen and type the environment name (empty means `default`). A permanent banner shows the name.

## How it is kept apart

| Risk | Protection |
|---|---|
| Training reads or writes live rows | Each environment is its own database. Requests for it use only its connection. |
| A live connection string listed as training | The database must carry the environment's marker. The setup script will not mark a database that holds accounts. |
| Two environments sharing a database | The marker names one environment. |
| A token used elsewhere | Tokens name their environment and are rejected by every other one, and by live. |
| Environment unknown or unreachable | The request is refused (503). It never falls back to live data. |
| Cached results mixing | Training requests do not use the cache. |
| Real email from practice | Nothing is sent in training mode. |

The databases are separate. The API server is shared with live work.

## Add an environment

1. Create an empty PostgreSQL database: a Supabase project, or a database on your own server. A database on another
   server also keeps practice load off the live database.
2. Build it. Needs `psql`.

   ```bash
   TRAINING_SETUP_URL='<owner connection of the NEW database>' scripts/setup-training-database.sh kandy
   ```

3. Add it to `TRAINING_DATABASE_URLS` on the API and redeploy:

   ```bash
   TRAINING_DATABASE_URLS={"default":"postgresql://...","kandy":"postgresql://..."}
   ```

4. Fill it (name no environment to reset them all):

   ```bash
   TRAINING_DATABASE_URLS=... TRAINING_PASSWORD='at least 12 characters' pnpm --filter api training:reset kandy
   ```

5. Nightly reset: set the repository variable `ENABLE_TRAINING_RESET=true` and the secrets `TRAINING_DATABASE_URLS`
   and `TRAINING_PASSWORD`.

## After adding a migration

Run step 2 again for each environment. It applies only the new files.

## Moving from the shared `training` schema

If you ran the earlier setup on the live database, remove what it created (this touches no live table):

```sql
DROP SCHEMA IF EXISTS training, app_training CASCADE;
DROP OWNED BY grs_training;
DROP ROLE IF EXISTS grs_training;
```

Delete the `TRAINING_DATABASE_URL` setting; the new one is `TRAINING_DATABASE_URLS`.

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

Every environment has these codes. The same code in live mode, or in another environment, is a different account.

## Limits

- Two-step verification is off in training.
- Large exports that need the separate export worker, and scheduled reports, run for live data only.
- Where a training database has no `pg_cron`, summary totals are rebuilt only at each reset.
- Each environment opens its own database connections from the API; set `connection_limit` in the URL if needed.
- Signing in to one mode in a browser signs that browser out of the other.
- Export files from training go to the same storage bucket as live ones.
