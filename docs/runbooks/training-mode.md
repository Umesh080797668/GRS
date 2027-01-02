# Training mode

Practice with invented census data on the same API, dashboard and app, in **one temporary database shared by all
trainees** of every district. It is active only during the annual training. Users turn on **Training mode** on the
sign-in screen. A permanent banner shows while they are in it.

## How it is kept apart

| Risk | Protection |
|---|---|
| Training reads or writes live rows | Training has its own database. Training requests use only its connection. |
| A live connection string set as training | The database must carry the training marker. The setup script will not mark a database that holds accounts. |
| A token used elsewhere | Training tokens are rejected by live, and live tokens by training. |
| Use outside the training dates, or database unreachable | The request is refused (503). It never falls back to live data. |
| Cached results mixing | Training requests do not use the cache. |
| Real email from practice | Nothing is sent in training mode. |

The databases are separate. The API server is shared with live work.

## Set up (once)

1. Create an empty PostgreSQL database: a Supabase project, or a database on your own server. Automation builds
   everything inside it, but does not create or delete the database itself.
2. On the API, set these and redeploy:

   ```bash
   TRAINING_DATABASE_URL=postgresql://...
   TRAINING_STARTS_ON=2027-03-01
   TRAINING_ENDS_ON=2027-03-14
   ```

3. In the GitHub repository:
   - Variables: `ENABLE_TRAINING_LIFECYCLE=true`, `TRAINING_STARTS_ON`, `TRAINING_ENDS_ON` (same as the API).
     Optional: `TRAINING_NIGHTLY_RESET=false` to keep trainees' work for the whole training.
   - Secrets: `TRAINING_SETUP_URL` (owner connection; with Supabase use the session pooler, port 5432, because
     GitHub runners have no IPv6) and `TRAINING_PASSWORD` (at least 12 characters).
4. Run the **Training database** workflow once by hand with `auto`, to check the connection.

## Each year

Change the two dates on the API (redeploy) and in the repository variables. Nothing else.

## What happens automatically

The workflow runs daily at 01:00 Sri Lanka time. It applies new migrations, then:

| When | Database | Action |
|---|---|---|
| Inside the dates | empty | **provision**: fill with synthetic data |
| Inside the dates | filled | **reset**, unless `TRAINING_NIGHTLY_RESET=false` |
| Outside the dates | filled | **cleanup**: remove all practice data and accounts |
| Outside the dates | empty | nothing |

Both dates are included. The API closes training by itself at midnight after the last day. GitHub may start a
scheduled run late, so on the first morning check that it ran.

## Reset or run by hand

Use **Run workflow** and choose `provision`, `reset` or `cleanup`, or from a terminal:

```bash
TRAINING_SETUP_URL=postgresql://... scripts/setup-training-database.sh
TRAINING_DATABASE_URL=postgresql://... TRAINING_PASSWORD=... pnpm --filter api training reset
```

A reset affects everyone who is practising. If the API uses `FIELD_ENCRYPTION_KEY` or similar data-protection
settings, set the same ones where you run this.

## Audit logs

Training activity is logged in the training database only, never in live. Before every reset and cleanup,
`account_audit`, `client_audit`, `access_log` and `audit_ledger` are copied to `training_archive.audit`:

```sql
SELECT archived_at, source_table, entry FROM training_archive.audit ORDER BY archived_at;
```

The archive stays after cleanup so the training can be reviewed. It is deleted when the next year's training is
provisioned. Entries refer to accounts by ID, and account IDs change at each reset.

## Moving from per-environment databases

Keep one of the databases, run the setup script on it (it re-marks it), set `TRAINING_DATABASE_URL`, and delete
`TRAINING_DATABASE_URLS` and the other training databases.

## Moving from the shared `training` schema

If you ran the earlier setup on the live database, remove what it created (this touches no live table):

```sql
DROP SCHEMA IF EXISTS training, app_training CASCADE;
DROP OWNED BY grs_training;
DROP ROLE IF EXISTS grs_training;
```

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

Many people can be signed in to one account at once, and they see each other's changes. The same code in live mode is
a different account.

## Limits

- Two-step verification and password lockout are off in training. Request rate limits still apply.
- Large exports that need the separate export worker, and scheduled reports, run for live data only.
- Where a training database has no `pg_cron`, summary totals are rebuilt only at each reset.
- Signing in to one mode in a browser signs that browser out of the other.
- Export files from training go to the same storage bucket as live ones, and cleanup does not delete them.
- Trainees must not type real personal data: it would be visible to everyone, and audit entries are archived.
