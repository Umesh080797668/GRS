# Runbook: field-level (envelope) encryption

## What exists

`FieldEncryptionService` (`apps/api/src/common/crypto/`) implements envelope encryption:

* every value gets its own random 256-bit data key (AES-256-GCM);
* the data key is wrapped by a key-encryption key (KEK) from `DATA_ENCRYPTION_KEYS` (`kid:base64`, first entry encrypts, all decrypt → rotation without re-encrypting at once);
* the KEK source is a small `KekProvider` interface: swap the env/file provider for **HashiCorp Vault Transit / OpenBao** (free, self-hosted) or a cloud KMS later without touching call sites;
* `blindIndex(value)` = keyed HMAC-SHA256 of the normalised value for equality search (`WHERE phone_e164_bidx = $1`).

Today it protects **MFA secrets**. Migration 18/19 already widened `clients.phone_e164`, `clients.phone_raw`, `profiles.phone_e164` to `text` and added `phone_e164_bidx` columns + indexes.

## Why client phone numbers are not encrypted yet (honest scope)

Turning it on is a data migration plus code changes, not a switch:

1. **Raw SQL paths** read/write the columns directly: the sync upsert (`sync.service.ts`) and duplicate lookup (`phone_e164 = ANY(...)`) must use the blind index and the service.
2. **Substring search** on phone (`contains` in client search) cannot work on ciphertext. Decide the product trade-off: exact-match search only (via blind index), or search by last 4 digits stored in a separate masked column.
3. **Duplicate detection** compares normalised numbers: it must compare blind indexes.
4. **Exports and reports** must decrypt (and be access-logged, which they already are).
5. Existing rows need a one-off backfill.

## Activation plan

1. **Done in code:** `phoneE164Bidx` is now written wherever the API writes `clients.phone_e164` (`ClientService` create/update and the `/sync/push` bulk upsert), via `FieldEncryptionService.phoneBlindIndex()`; it leaves the column empty (and never fails the save) if `BLIND_INDEX_KEY` is missing. **To do per environment:** set the production `BLIND_INDEX_KEY`, take a backup, then run `BLIND_INDEX_KEY=... node scripts/backfill-phone-bidx.cjs --dry-run` followed by the real run to index existing rows. Not yet covered: `profiles.phone_e164` writes (account service) and the import service.
2. Switch duplicate lookups and search to the blind index. Release. Verify behaviour is unchanged.
3. Encrypt on write behind a feature flag (`FIELD_ENCRYPTION_ENABLED`), reads decrypt transparently (legacy plaintext rows pass through unchanged, `decrypt()` already handles them).
4. Backfill-encrypt existing rows in batches, then drop plaintext-dependent code paths.
5. Consent records and other sensitive columns follow the same pattern.

Do each step as its own release with a database backup taken first.

## Operating rules

* Keys never live in the database or the repository; keep a sealed offline copy of `DATA_ENCRYPTION_KEYS`.
* `BLIND_INDEX_KEY` must never change after data is indexed (changing it requires re-indexing everything).
* Do not log decrypted values; the PII scrubber already redacts phone patterns.
