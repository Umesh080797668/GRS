# Runbook: two-step verification (TOTP)

Applies to `super_admin`, `admin`, `cg`, `dc` (`MFA_REQUIRED_ROLES`). Anyone who enrols is asked for a code at sign-in.
Works with any authenticator app (Google Authenticator, Microsoft Authenticator, Aegis, 2FAS).

## How sign-in works

`POST /v1/auth/login` → password OK →
* enrolled: `{ mfaRequired: true, mfaToken }` → `POST /v1/auth/mfa/verify { mfaToken, code | recoveryCode }` → session.
* required but not enrolled (`MFA_ENFORCEMENT=hard`): `{ mfaSetupRequired: true, mfaToken }` → `/mfa/setup/start` (secret + QR) → `/mfa/setup/confirm { code }` → session + 8 one-time recovery codes.

`mfaToken` lasts 5 minutes and is never accepted as a bearer token. A forced password change also ends in the MFA step.
Codes are checked with ±1 time-step tolerance, a used code cannot be replayed, and attempts are rate-limited (5/min) and logged.

## Rollout plan

1. `MFA_ENFORCEMENT=soft`: enrolled users must verify, others still sign in. Ask every privileged user to enrol (dashboard sign-in shows the setup if required, or call `/mfa/enroll/*` while signed in).
2. When all have enrolled, set `MFA_ENFORCEMENT=hard` (or set `MFA_ENFORCE_AFTER=<ISO date>` to schedule it).
3. Raise the mobile `minSupportedVersion`: app builds without the MFA screen cannot sign DC users in under `hard`.

## Lost phone / lost recovery codes

A super_admin runs `POST /v1/security-admin/accounts/:id/reset-mfa`. It deletes the factor, signs the account out everywhere and logs `mfa_reset`; the user enrols again at next sign-in. Resetting is itself a sensitive action: verify the person by a second channel first.
Users can replace their recovery codes with `POST /v1/auth/mfa/recovery-codes` (needs a current code).

## Emergency off-switch

`MFA_ENFORCEMENT=off` disables the second step for everyone (enrolments are kept). Use only during an incident and record why.

## Not included

WebAuthn/passkeys were not implemented. They can be added next to TOTP using the same `mfa_factors` pattern and the free `@simplewebauthn/server` library.
