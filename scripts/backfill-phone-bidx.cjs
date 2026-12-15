#!/usr/bin/env node
/**
 * Fills clients.phone_e164_bidx / profiles.phone_e164_bidx for rows written before
 * blind-index writes were added (step 1 of docs/runbooks/field-encryption.md).
 *
 *   BLIND_INDEX_KEY=<base64> DATABASE_URL=... node scripts/backfill-phone-bidx.cjs [--dry-run] [--batch 1000]
 *
 * Safe to re-run: only rows with a phone and no index are touched. Uses the same
 * HMAC-SHA256(trim(e164)) as FieldEncryptionService.phoneBlindIndex(), so the values
 * match what the API writes. BLIND_INDEX_KEY must be the production key and must never
 * change afterwards. Take a database backup first.
 */
const crypto = require('crypto');
const fs = require('fs');
const { PrismaClient } = require('@prisma/client');

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const bi = args.indexOf('--batch');
const batch = bi >= 0 ? Math.max(1, parseInt(args[bi + 1], 10) || 1000) : 1000;

function readKey() {
  let raw = process.env.BLIND_INDEX_KEY;
  if (!raw && process.env.BLIND_INDEX_KEY_FILE) {
    raw = fs.readFileSync(process.env.BLIND_INDEX_KEY_FILE.trim(), 'utf8');
  }
  if (!raw || !raw.trim()) throw new Error('BLIND_INDEX_KEY (or BLIND_INDEX_KEY_FILE) is required');
  const key = Buffer.from(raw.trim(), 'base64');
  if (key.length < 32) throw new Error('BLIND_INDEX_KEY must decode to at least 32 bytes');
  return key;
}

const key = readKey();
const bidx = (e164) => crypto.createHmac('sha256', key).update(e164.trim()).digest('hex');

async function backfill(prisma, table) {
  let total = 0;
  for (;;) {
    const rows = await prisma.$queryRawUnsafe(
      `SELECT id::text AS id, phone_e164 AS phone FROM "${table}"
        WHERE phone_e164 IS NOT NULL AND phone_e164 <> '' AND phone_e164_bidx IS NULL
          AND phone_e164 NOT LIKE 'enc:v1:%'
        ORDER BY id LIMIT ${batch}`,
    );
    if (rows.length === 0) break;
    if (dryRun) {
      total += rows.length;
      console.log(`[dry-run] ${table}: would index at least ${rows.length} rows (stopping after first batch)`);
      break;
    }
    const ids = rows.map((r) => r.id);
    const hashes = rows.map((r) => bidx(r.phone));
    await prisma.$executeRawUnsafe(
      `UPDATE "${table}" t SET phone_e164_bidx = v.h
         FROM (SELECT unnest($1::uuid[]) AS id, unnest($2::text[]) AS h) v
        WHERE t.id = v.id AND t.phone_e164_bidx IS NULL`,
      ids,
      hashes,
    );
    total += rows.length;
    console.log(`${table}: indexed ${total} rows so far`);
  }
  return total;
}

(async () => {
  const prisma = new PrismaClient();
  try {
    for (const table of ['clients', 'profiles']) {
      const n = await backfill(prisma, table);
      console.log(`${table}: done (${n} rows${dryRun ? ', dry run' : ''})`);
    }
  } finally {
    await prisma.$disconnect();
  }
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
