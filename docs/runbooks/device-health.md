# Device fleet health

Shows which staff phones need support. Dashboard page **Device health** (`/device-health`), API
`GET /v1/device-health?problem=silent|stuck|outdated`.

## Who sees what

| Role | Phones |
|---|---|
| `sda` | Own DS division |
| `dc` | Own district |
| `cg`, `admin`, `super_admin` | National |
| `cdc_secretary`, `team_member` | No access |

## What a phone reports

App version and flavor, time since the last successful sync, number of items waiting to be sent, last sync error
code, free storage and battery. No household, person or location data. Anything that is not a number or an error
code is dropped by the API.

It is sent with the first keep-alive after sign-in or app open, then every 15 minutes while the app is open, and
after each sync run (including background sync). Free storage and battery come from Android only, and are not read
during background sync, so the last values are kept.

## Problems

| Problem | Meaning | What to try |
|---|---|---|
| Not reporting (`silent`) | Nothing for `DEVICE_SILENT_HOURS` (72) | Call the officer. Check the phone is charged, has data and is signed in |
| Records stuck (`stuck`) | Unsent work for `DEVICE_STUCK_HOURS` (24) with no successful sync in that time | Read the last error code, open the app online, press Sync now. Do **not** wipe or reinstall: unsent records would be lost |
| Old app version (`outdated`) | Older than the newest release of its flavor, else the `latest_version` setting | Update from inside the app |

Notes:

- A phone below `min_supported_version` is refused by the API, so it keeps its old version here and goes silent.
- A reinstalled or replaced phone leaves its old row, which shows as silent until it is removed after 180 days.
- On a shared phone, an earlier account is listed only while it still has work waiting.
- App versions released before this feature report only their version and that they are alive.

## Alerts

Off unless `DEVICE_ALERTS_ENABLED=true`. Each `sda` and `dc` user with an email gets their own area; `admin` and
`super_admin` get the national list. Emails hold counts and up to 20 staff codes per problem, at most once a day
per area.

The API checks hourly while it has traffic. Silence needs no traffic, so also run the external cron:
`.github/workflows/device-alerts.yml` (set the variable `ENABLE_DEVICE_ALERTS=true` and the secrets
`DATABASE_URL`, `SMTP_URL`, `SMTP_FROM`), or anywhere else with `pnpm --filter api device-alerts`.

## Set-up

1. Apply migration `57_device_status.sql` (the training database picks it up on its next setup run).
2. Deploy the API, then the dashboard.
3. Release the mobile app.
4. Check that releases or the `latest_version` setting are current, or nothing is flagged as outdated.
5. Enable alerts if wanted.
