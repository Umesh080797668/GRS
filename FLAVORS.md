# GRS mobile flavors

| Flavor | Android applicationId | Launcher name | Roles | Screens compiled in |
|---|---|---|---|---|
| full | lk.gov.grs.mobile (unchanged) | GRS Mobile | sda, dc, cdc_secretary, team_member | all |
| sda  | lk.gov.grs.mobile.sda  | GRS SDA  | sda | /sda only |
| dc   | lk.gov.grs.mobile.dc   | GRS DC   | dc | /sda only |
| cdc  | lk.gov.grs.mobile.cdc  | GRS CDC  | cdc_secretary | field + CDC screens |
| team | lk.gov.grs.mobile.team | GRS Team | team_member | field screens |

Run:    flutter run --flavor sda --dart-define=FLAVOR=sda
Build:  apps/mobile/scripts/build_flavors.sh all-flavors   (APKs -> build/dist/)
Always pass --dart-define=FLAVOR=<flavor>: it drives screen trimming (tree shaking).

## Updater / releases
- DB: migration `24_app_release_flavor.sql` adds `app_releases.flavor` (existing rows = full);
  unique key becomes (version, flavor). Run it, then `prisma generate`.
- API: `GET /v1/releases/latest|manifest|check|download?flavor=sda`; no flavor = full.
  `POST /v1/releases` accepts optional `flavor`.
- Mobile updater sends its own flavor, so each app only gets its own APK.
- CI (`release-apk.yml`) builds all 5 APKs: `app-release.apk` (full, historical name) and
  `grs-sda|dc|cdc|team.apk`; manifest.json has a `flavors` map; backend is notified once per flavor.

Apply: from repo root, `git apply grs-flavors.patch`
