# Mobile Hardening — Status, Threat Model and Plan

Scope: the Flutter field app (`apps/mobile`) and its update channel. Companion to
[`SECURITY_HARDENING.md`](../SECURITY_HARDENING.md) (API/database).

Legend: ✅ in place · 🟡 partial · ⬜ not started. Everything marked ⬜ is a **proposal**, not shipped behaviour.

## 1. Status

| # | Area | Status | Notes |
| --- | --- | :-: | --- |
| 1 | Encrypted local database (SQLCipher, key in platform keystore) | ✅ | Device-verified; wrong-key rejection tested |
| 2 | Token storage in platform keystore | ✅ | `flutter_secure_storage` |
| 3 | Wipe on user switch; fresh-install marker | ✅ | Prevents data bleed between users |
| 4 | App lock | ✅ | |
| 5 | Forced-update gate (HTTP 426) | ✅ | Blocks outdated builds from syncing |
| 6 | Android permission allow-list enforced in CI | ✅ | New permissions fail the build |
| 7 | Certificate pinning | 🟡 | **Implemented, off by default** (`PINNED_CA_PEM_B64`); needs the production CA chain and a staged rollout — §2 |
| 8 | Root / tamper signal | 🟡 | **Implemented** as an informational daily report, visible on the dashboard's Device security page; never blocks the user — §3 |
| 9 | Remote lock / wipe of lost devices | 🟡 | **Implemented end to end** (API, database, app, dashboard page, offline expiry); needs a Flutter build and device test — §3 |
| 10 | Crash and ANR reporting | 🟡 | **Implemented end to end**: scrubbed local log, Android exit-reason (ANR/crash) import, background upload, and a dashboard view — §5 |
| 11 | In-app "Report a problem" | 🟡 | **Implemented** (Settings → Report a problem), share-sheet based — §5 |
| 12 | Screen-reader (TalkBack) support | 🟡 | Shared tap widget fixed, icon buttons labelled, CI guard added; a per-screen TalkBack pass is still needed — §5 |
| 13 | APK update channel integrity | 🟡 | Checksum, host allow-list **and on-device signing-certificate continuity check**; key custody still open — §4 |

"🟡" for the mobile rows means the code is written and its pure logic is tested, but the Flutter/Android parts were **not
compiled in the environment where they were written**. Run `flutter analyze && flutter test` and a TalkBack/device pass
before releasing.

## 2. Certificate pinning

**Important technical fact:** Android's `network_security_config.xml` pin-sets apply to the Java/Kotlin HTTP stack. The app
uses Dart's `http` package, which sits on `dart:io` and **does not consult** that file, so pinning is done in Dart.

**What is implemented** (`apps/mobile/lib/services/certificate_pinning.dart`):

- When the app is built with `--dart-define=PINNED_CA_PEM_B64=<base64 PEM of the pinned root CA(s)>`, the **API client only**
  uses a `SecurityContext(withTrustedRoots: false)` that trusts exactly those roots. A connection whose chain does not end
  in a pinned root is refused.
- Without the define (the default), nothing changes: existing builds behave as before.
- A malformed value throws at start-up instead of silently disabling pinning.
- APK downloads (GitHub) and other hosts are unaffected: they keep the normal trust store.

**Why roots, not leaves or intermediates:** leaf certificates rotate every 60–90 days on managed platforms, and a trust store
containing only an intermediate may not validate as a partial chain. Pin the self-signed root(s).

**Producing the value:** run `scripts/export-pinned-ca.sh <api-host>` from a machine that can reach production. It prints the
base64 value and the root's subject, expiry and SHA-256 fingerprint. Record them with the date in `docs/security/pins.md`.

**Rollout (a wrong pin bricks every field device):**

1. Build a **staging** APK with the pin and test sign-in, sync, area download and update on real devices and on the mobile
   networks field staff use (some carriers and corporate proxies re-sign TLS and will fail pinning by design).
2. Pin **at least two** roots (current and backup) so a CA change does not lock devices out; keep an expiry reminder.
3. Ship to a pilot group first, then everyone. Keep one release able to ship an unpinned build quickly.

Decision still needed: which root the production host actually chains to today (the hosting provider may change it).

## 3. Root/tamper signal and remote lock/wipe

### Root / tamper signal (informational)

Treated as a *signal*, not a gate: field staff use cheap, often old devices and a hard block would lock out legitimate users.

- **App:** once a day (on the activity heartbeat) it looks for common indicators — an `su` binary, a `test-keys` build, an
  emulator, a debug build — and reports the names to `POST /v1/device/integrity`. File probing is injected so the logic is
  unit-tested (`device_integrity_signals.dart`).
- **API:** the signals are allow-listed, de-duplicated and stored as a `device_integrity_flagged` security event with the
  installation id and app version. Nothing else about the device is stored.
- It is easy to evade and **must not** be used for authorisation; the server stays the authority (JWT, scope, RLS).
- Google Play Integrity is not available because the app is distributed outside Google Play.
- **Dashboard:** *Device security* (administrators only) lists recent integrity and command events with the account's user code.

### Remote lock / wipe

**Flow**

1. An administrator calls `POST /v1/security-admin/accounts/:id/device-commands` with `command: lock | wipe`, an optional
   `device_id` (omit for every device of the account), a reason, and optionally `revoke_sessions`. `super_admin` / `admin` only.
   The command is stored in `device_commands`, audited in the hash-chained ledger and a `device_command_issued` event is written.
2. The app asks `GET /v1/device/commands?device_id=<installation id>` on start-up, on resume and from the activity heartbeat
   (rate-limited to one check per two minutes).
3. **Wipe:** the app deletes its encrypted database and key, then acknowledges, then clears every secret in the keystore
   and ends the session. The data is erased even if the acknowledgement cannot be sent; the server re-delivers after the next
   sign-in so the acknowledgement eventually lands.
4. **Lock:** the app acknowledges and ends the session but **keeps** the encrypted data, so unsynced records are not
   destroyed; the legitimate user signs in again.
5. A wipe outranks a lock. Commands expire after 30 days. Issuing the same pending command twice returns the existing one.

**Issuing a command (dashboard):** *Device security* → find the account → choose *All devices* or one phone → *Lock* or *Wipe*
→ optional reason. A wipe asks the operator to type the account's user code. The page also shows the command history
(pending / executed / expired). Each phone is listed by the first characters of its installation id and its last activity,
taken from session records (`mobile-<installation id>`).

**Offline expiry (implemented):** the app remembers the last time the server answered (login, token refresh, heartbeat). If a
device has been out of contact for more than **30 days** (`--dart-define=OFFLINE_EXPIRY_DAYS=…`, `0` disables) the next start or
heartbeat ends the session like a *lock*: the encrypted data and unsynced records stay, but nothing is shown until the agent
reconnects and signs in. This deliberately bounds the offline-recording promise of Blueprint §7.6; set a longer value for
campaigns where agents work weeks without coverage.

**Honest limits**

- A command is delivered only when the device next contacts the API **while signed in**. A phone that never goes online again,
  or sits on the login screen, is not reached; the offline expiry above limits how long its data stays usable.
- `revoke_sessions: true` cuts access immediately but means the device can no longer fetch the command. Use it only when
  stopping server access matters more than erasing local data.
- The installation id is created on first launch and replaced after a wipe. Login, token refresh, area switch, logout and the
  activity heartbeat now send `mobile-<installation id>` (they used the constant `'mobile-device'`). The `mobile` prefix is what
  the API uses to classify the client. Phones still on an older app version appear on the Device security page as
  "older app version" and can only be reached by an account-wide command. Record provenance in sync pushes
  (`mobile-<profile id>`) is unchanged.
- The offline expiry cannot protect a phone whose clock is set backwards.

## 4. APK update channel

### How it works today (from `apps/mobile/lib/services/app_updater_service.dart` and `release-apk.yml`)

1. CI builds and signs the APK when a version tag is pushed and publishes it as a GitHub Release asset.
2. A release record (version, `min_supported_version`, APK URL, SHA-256) is registered with the API (`POST /v1/releases`),
   authorised by the `X-Release-Secret` header (constant-time compared against `RELEASE_SECRET`) or by an authorised admin session.
3. The app asks the API for the latest release, downloads the APK **only from an allow-listed host** (`github.com` release assets, `objects.githubusercontent.com`, or the
   configured API host), verifies the **SHA-256**, and hands it to Android's package installer.
4. **Before** launching the installer, the app's Android code compares the downloaded APK's signing certificate with the
   installed app's (`verifyApkCertificate` in `MainActivity.kt`) and refuses a mismatch; Android enforces the same rule again
   at install time.

### Threat model

| Threat | Today | Residual risk |
| --- | --- | --- |
| Network attacker swaps the APK in transit | HTTPS + allow-listed host + SHA-256 | Low |
| Attacker tampers with the APK on the host but not the metadata | SHA-256 mismatch → rejected | Low |
| Attacker (or compromised admin) changes **both** APK and checksum in the release record | The app and Android both reject an APK signed with a different key than the installed one | Medium — depends entirely on the signing key staying secret |
| **Signing key stolen** | — | **High**: an attacker can ship a validly signed malicious update to every device |
| Compromised CI / GitHub account signs a malicious build | Signing happens in CI with the key in repository secrets | **High** |

The SHA-256 comes from the same API that supplies the URL, so it protects against corruption and partial compromise, not
against a compromised API or release secret. **The signing key is the real trust anchor.**

### Key-custody findings (to confirm with the owner)

- The workflow reads the keystore from GitHub Actions secrets (`ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`,
  `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`). That means the key is **online**, held by GitHub, and available to anyone who
  can modify the workflow on a protected branch or push a tag. The "key is stored offline" property **does not currently hold**.

### Recommended actions

| # | Action | Effort |
| --- | --- | --- |
| G1 | Keep an **offline, encrypted backup** of the keystore (two copies, separate locations) and record who holds the passphrase | Low |
| G2 | Move signing into a GitHub **Environment** (`release`) with **required reviewers** and restrict it to protected tags; protect `main` and `v*` tags | Low |
| G3 | ~~On-device certificate check~~ — **already in place** (continuity with the installed app). Optional extra: publish the expected certificate SHA-256 in the release record so a *first* install can be checked too | Low |
| G4 | Sign locally / on a hardware-backed key (HSM, YubiKey) instead of CI, uploading only the signed APK | Medium |
| G5 | Rotate `RELEASE_SECRET`, restrict `POST /v1/releases` to `super_admin` with MFA, and audit-log every call | Low |
| G6 | Publish SHA-256 and certificate fingerprint on a second channel (e.g. the dashboard) so field leads can compare | Low |

## 5. Quality of the field experience

**Crash and ANR reporting (implemented).**
`FlutterError.onError` and `PlatformDispatcher.onError` write scrubbed entries to a small rotating log in the app's private
storage (`diagnostics_service.dart`). On Android 11+ the app also imports the system's own record of why earlier processes
ended (ANR, crash, native crash) through a small native channel (`recentExitReasons` in `MainActivity.kt`), so ANRs are
captured **without a new SDK**. The scrubber removes e-mail addresses, user codes, NICs, phone numbers and tokens and keeps
UUIDs (`diagnostics_scrub.dart`, unit-tested; the API has a twin, `scrub-text.ts`, tested against the same cases).

**Automatic upload (implemented).** Each entry is also queued in a bounded outbox (100 entries). While signed in and online,
the heartbeat sends up to 20 entries per call (`POST /v1/device/diagnostics`, at most every 10 minutes, retried on failure).
The API scrubs again, truncates to 2,000 characters, clamps device clocks, caps each account at 200 reports per hour
(HTTP 429) and keeps rows for **30 days** (`grs_run_retention()`). Administrators read them on the Device security page.
Builds can disable the upload with `--dart-define=DIAGNOSTICS_UPLOAD=false`. The Report a problem screen tells users that
reports are also sent automatically. Nothing about households or clients is ever included.

**In-app "Report a problem" (implemented).** Settings → *Report a problem* shows exactly what will be shared (app version,
OS, installation id, recent scrubbed errors, an optional note) and sends it through the system share sheet, so it works
offline and nothing leaves the phone without the user's action. Trilingual (en/si/ta).

**Accessibility.**
- `GrsBounceTouch`, the shared tap widget behind settings rows and cards, handled taps through `onTapDown`/`onTapUp` only,
  which screen readers cannot activate. It now exposes a labelled button with an explicit tap action.
- Every `IconButton` now has a tooltip; `scripts/check-a11y-labels.cjs` fails CI if a new one has none.
- Still to do: a TalkBack walk-through of sign-in, the client form, sync and *My Records*, field-by-field labels in the
  client form, and a check that error text is announced.

## 6. Priorities

1. **G1, G2, G5** (key custody) — hours of work, remove the largest risk.
2. Build and device-test everything marked 🟡 above (`flutter analyze`, `flutter test`, TalkBack, a wipe/lock drill on a spare phone).
3. Pin in staging, then pilot, then enforce (§2).
4. Per-screen accessibility pass (TalkBack).
5. Decide the offline-expiry length for the campaign (default 30 days).
