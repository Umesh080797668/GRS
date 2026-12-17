-- =============================================================================
-- GRS Database Migration 20: columns for encrypting WhatsApp/phone numbers at rest
--   * whatsapp_raw / whatsapp_e164 widened to text (ciphertext is longer than the plaintext)
--   * whatsapp_e164_bidx: keyed blind index for exact WhatsApp-number lookups
--   * phone_last4: last 4 digits of the phone number for partial search
--   Additive / metadata-only (expand step). Values are filled by the API on every write and
--   by `node dist/src/scripts/field-encryption.cli.js --phase index` for existing rows.
-- =============================================================================
-- lint-allow: alter-type: varchar -> text only widens the column (metadata-only change in PostgreSQL, no table rewrite)
BEGIN;

ALTER TABLE "clients" ALTER COLUMN "whatsapp_raw" TYPE TEXT;
ALTER TABLE "clients" ALTER COLUMN "whatsapp_e164" TYPE TEXT;
ALTER TABLE "clients" ADD COLUMN IF NOT EXISTS "whatsapp_e164_bidx" CHAR(64);
ALTER TABLE "clients" ADD COLUMN IF NOT EXISTS "phone_last4" CHAR(4);

COMMIT;
