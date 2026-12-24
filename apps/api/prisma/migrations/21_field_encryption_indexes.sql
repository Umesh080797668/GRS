-- =============================================================================
-- GRS Database Migration 21: indexes for the encrypted-phone lookups
--   Separate file because CREATE INDEX CONCURRENTLY cannot run inside a transaction;
--   it builds without blocking writes. If your migration runner wraps files in a
--   transaction, run this file with psql instead.
-- =============================================================================
CREATE INDEX CONCURRENTLY IF NOT EXISTS "clients_whatsapp_e164_bidx_idx"
  ON "clients"("whatsapp_e164_bidx");
-- Partial phone search (last 4 digits) inside one GN division, without decrypting anything.
CREATE INDEX CONCURRENTLY IF NOT EXISTS "clients_gn_phone_last4_idx"
  ON "clients"("gn_id", "phone_last4");
