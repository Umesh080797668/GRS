# Runbook: protecting personal data at rest (phone and WhatsApp numbers)

## What is protected

| Table | Columns | Stored as | Searchable by |
|---|---|---|---|
| `clients` | `phone_raw`, `phone_e164`, `whatsapp_raw`, `whatsapp_e164` | envelope-encrypted when `FIELD_ENCRYPTION_ENABLED=true` | full number: blind index (`phone_e164_bidx`, `whatsapp_e164_bidx`); last 4 digits: `phone_last4` |
| `profiles` | `phone_e164` | same | full number: `phone_e164_bidx` |

* **Envelope encryption** (`FieldEncryptionService`): every value gets its own random 256-bit data key (AES-256-GCM); the data key is wrapped by a key-encryption key from `DATA_ENCRYPTION_KEYS` (`kid:base64`, first entry encrypts, all decrypt, so keys rotate without a big-bang re-encrypt). The key source is a small `KekProvider` interface: swap it for Vault Transit / OpenBao (free, self-hosted) or a cloud KMS without touching call sites.
* **Blind index**: keyed HMAC-SHA256 of the number (`BLIND_INDEX_KEY`), equality only.
* **Where it applies** (`PiiCodec` + a Prisma client extension in `PrismaService`):
  * every ORM write maintains the index columns and, when enabled, encrypts the value;
  * every ORM read decrypts, including nested includes, so services and the dashboard see plaintext;
  * equality / `IN` filters on an indexed column become `blind index = x OR plaintext = x` (correct before, during and after the backfill);
  * substring filters on an encrypted column throw instead of silently matching nothing;
  * the two raw-SQL statements that touch these columns (sync upsert, duplicate lookup) call the codec explicitly.
* **Product trade-off:** once enabled, client search by phone is **exact** (a full number) or by the **last 4 digits**; partial numbers such as "0771" no longer match. Duplicate detection keeps working through the blind index.

## Turning it on (each step is safe to stop after)

Take a database backup first (`docs/runbooks/backup-restore.md`).

1. **Migrate** (`20_field_encryption_columns.sql`, then `21_field_encryption_indexes.sql` with psql because it uses `CONCURRENTLY`), set `BLIND_INDEX_KEY` and `DATA_ENCRYPTION_KEYS`, deploy the API. From now on every write fills the index columns. Nothing is encrypted yet.
2. **Index existing rows:** `pnpm --filter api build`, then
   `node apps/api/dist/src/scripts/field-encryption.cli.js --phase index` (dry run), then add `--apply`. (The older `scripts/backfill-phone-bidx.cjs` covers only `phone_e164`; this tool covers every indexed column.)
3. **Check** search and duplicate detection against a few known numbers.
4. **Encrypt existing rows:** `--phase encrypt` (dry run), then `--apply`. Idempotent and resumable; each row is updated only if it is unchanged since it was read, so values saved by the app meanwhile are never overwritten.
5. **Switch on writes:** set `FIELD_ENCRYPTION_ENABLED=true` and deploy. (Reads already handle both forms, so this order never breaks anything. The API refuses to start with the flag on but without keys.)
6. **Verify:** `--phase verify --require-complete` decrypts every value and fails if plaintext remains.

Rollback: set `FIELD_ENCRYPTION_ENABLED=false`. Existing ciphertext keeps being decrypted on read; new writes are plaintext again.

## Key rotation

1. Prepend a new key: `DATA_ENCRYPTION_KEYS=2027-06:<new>,2026-12:<old>`, deploy.
2. `--phase rewrap --apply` re-seals values still under a retired key.
3. When `--phase verify` shows nothing uses the old key, drop it. `BLIND_INDEX_KEY` must **never** change after rows are indexed (changing it means re-indexing everything with `--phase index` after clearing the index columns).

## Operating rules

* Keys never live in the database or the repository; keep a sealed offline copy of `DATA_ENCRYPTION_KEYS` and `BLIND_INDEX_KEY`. Losing them makes the data unrecoverable.
* Do not log decrypted values (the PII scrubber already redacts phone patterns).
* Backups contain ciphertext once step 4 is done, and plaintext before. Backups taken earlier age out under the backup schedule.
