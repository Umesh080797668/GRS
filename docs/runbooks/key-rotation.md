# Runbook: signing keys, data-encryption keys and secrets

## Where secrets live (free options)

Pick one; the API reads either `NAME` or `NAME_FILE`, so nothing has to be a plain env var:

| Option | Cost | Notes |
|---|---|---|
| **Doppler** (Developer plan) / **Infisical** (cloud free tier) | free | Sync to Vercel/hosts; audit log of secret reads |
| **HashiCorp Vault OSS** / **OpenBao** | free, self-hosted | Agent writes secrets to files → `*_FILE` |
| **SOPS + age** | free | Encrypted secrets file committed to git, decrypted at deploy |
| **Docker/Kubernetes secrets** | free | Mounted as files → `*_FILE` |
| Vercel/host "sensitive" env vars | free | Acceptable minimum; no rotation tooling |

Never commit `.env` files, and never put private keys in the dashboard/mobile apps.

## Generate keys

```bash
node scripts/generate-security-keys.cjs --alg RS256 --kid 2026-12
```
Store `JWT_SIGNING_KEY`, `DATA_ENCRYPTION_KEYS`, `BLIND_INDEX_KEY`, `METRICS_TOKEN` in the secrets manager.
The printed `{"kid","pem"}` line is the **public** half; keep it, you need it when the key is retired.

## First move from the shared HS256 secret (nobody is signed out)

1. Set `JWT_SIGNING_KEY` (+ `JWT_ALGORITHM`, `JWT_SIGNING_KID`) and `JWT_ACCEPT_LEGACY_HS256=true`, keep `JWT_ACCESS_SECRET`.
2. Deploy. New tokens are RS256 with a `kid`; tokens still signed HS256 keep working.
3. After 15 minutes (the access-token lifetime) remove `JWT_ACCEPT_LEGACY_HS256` and `JWT_ACCESS_SECRET`,
   and set `JWT_REQUIRE_ASYMMETRIC=true`. Refresh tokens are opaque database rows, so users never re-login.

## Rotate the signing key (every 6-12 months, or at once after a suspected leak)

1. Generate a new pair with a new `--kid`.
2. Put the **current** public key into `JWT_VERIFY_PUBLIC_KEYS` (`[{"kid":"old","pem":"..."}]`).
3. Replace `JWT_SIGNING_KEY` and `JWT_SIGNING_KID` with the new pair. Deploy.
4. After 15 minutes remove the retired entry from `JWT_VERIFY_PUBLIC_KEYS`.

On a **suspected leak** do the same but also revoke sessions: `UPDATE profiles SET token_version = token_version + 1;`
invalidates every access token immediately (users refresh silently), and `UPDATE refresh_tokens SET revoked_at = now() WHERE revoked_at IS NULL;`
signs everyone out.

Other services can verify tokens offline from `GET /.well-known/jwks.json`.

## Rotate the data-encryption key

1. Generate a new 32-byte key: `openssl rand -base64 32`.
2. Prepend it: `DATA_ENCRYPTION_KEYS=2027-06:<new>,2026-12:<old>`. Deploy. New writes use the new key, old data still decrypts.
3. Re-wrap stored values (MFA secrets, later encrypted columns) with the new key, then remove the old key once nothing references it.
   `FieldEncryptionService.needsRotation()` / `rewrap()` exist for this; a rewrap script is part of activating field encryption.

Losing every copy of a data-encryption key makes the data it protects unrecoverable. Keep a sealed offline copy.
