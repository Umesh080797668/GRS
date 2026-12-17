/**
 * Backfill / rotate / verify protection of personal-data columns.
 *
 *   node dist/src/scripts/field-encryption.cli.js --phase index   [--apply] [--batch 500]
 *   node dist/src/scripts/field-encryption.cli.js --phase encrypt [--apply]
 *   node dist/src/scripts/field-encryption.cli.js --phase rewrap  [--apply]
 *   node dist/src/scripts/field-encryption.cli.js --phase verify  [--require-complete]
 *
 * Default is a dry run; nothing is written without --apply. Safe to stop and re-run.
 * Each row is updated only if the columns it read are still unchanged, so a value the app
 * saved in the meantime is never overwritten. Take a backup first (docs/runbooks/field-encryption.md).
 */
import * as dotenv from 'dotenv';
import { PrismaClient } from '@prisma/client';
import { FieldEncryptionService } from '../common/crypto/field-encryption.service';
import { Phase, Row, TABLES, TableSpec, planRow } from './field-encryption.plan';

dotenv.config();

const args = process.argv.slice(2);
const flag = (name: string) => args.includes(`--${name}`);
const opt = (name: string, fallback: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};

const phase = opt('phase', '') as Phase | 'verify';
const apply = flag('apply');
const batch = Math.max(1, parseInt(opt('batch', '500'), 10) || 500);

function selectColumns(spec: TableSpec): string[] {
  return [...new Set([...spec.columns, ...Object.values(spec.blind), ...Object.values(spec.last4)])];
}

async function run(): Promise<void> {
  if (!['index', 'encrypt', 'rewrap', 'verify'].includes(phase)) {
    throw new Error('Use --phase index | encrypt | rewrap | verify');
  }
  const svc = new FieldEncryptionService();
  if (phase !== 'verify' && !svc.blindIndexEnabled) throw new Error('BLIND_INDEX_KEY is required');
  if ((phase === 'encrypt' || phase === 'rewrap' || phase === 'verify') && !svc.enabled) {
    throw new Error('DATA_ENCRYPTION_KEYS is required');
  }
  // Plain client on purpose: the app's PII extension must not interfere with raw maintenance.
  const prisma = new PrismaClient();
  let plaintextLeft = 0;
  try {
    for (const spec of TABLES) {
      const cols = selectColumns(spec);
      let cursor = '00000000-0000-0000-0000-000000000000';
      let scanned = 0;
      let changed = 0;
      let skipped = 0;
      for (; ;) {
        const rows = await prisma.$queryRawUnsafe<Array<Row & { id: string }>>(
          `SELECT id::text AS id, ${cols.map((c) => `"${c}"::text AS "${c}"`).join(', ')}
             FROM "${spec.table}" WHERE id > $1::uuid ORDER BY id LIMIT ${batch}`,
          cursor,
        );
        if (rows.length === 0) break;
        cursor = rows[rows.length - 1].id;
        scanned += rows.length;

        if (phase === 'verify') {
          for (const row of rows) {
            for (const col of spec.columns) {
              const v = row[col];
              if (!v) continue;
              if (svc.isEncrypted(v)) svc.decrypt(v); // throws if a key is missing or the value was tampered with
              else plaintextLeft++;
            }
          }
          continue;
        }

        const updates: Array<{ id: string; row: Row; next: Row }> = [];
        for (const row of rows) {
          const next = planRow(spec, row, phase, svc);
          if (next) updates.push({ id: row.id, row, next });
        }
        changed += updates.length;
        if (!apply || updates.length === 0) continue;

        for (const u of updates) {
          const setCols = Object.keys(u.next);
          // Optimistic guard: only write if every column we read is still what we read.
          const sets = setCols.map((c, i) => `"${c}" = $${i + 2}`).join(', ');
          const guards = cols.map((c, i) => `"${c}"::text IS NOT DISTINCT FROM $${setCols.length + 2 + i}`).join(' AND ');
          const n = await prisma.$executeRawUnsafe(
            `UPDATE "${spec.table}" SET ${sets} WHERE id = $1::uuid AND ${guards}`,
            u.id,
            ...setCols.map((c) => u.next[c]),
            ...cols.map((c) => u.row[c] ?? null),
          );
          if (n === 0) skipped++; // changed by the app meanwhile; the next run picks it up
        }
        console.log(`${spec.table}: ${scanned} scanned, ${changed} planned, ${skipped} skipped (changed concurrently)`);
      }
      console.log(
        `${spec.table}: phase=${phase} ${apply || phase === 'verify' ? '' : '(dry run) '}scanned=${scanned} ${phase === 'verify' ? '' : `needing change=${changed} concurrent-skips=${skipped}`}`,
      );
    }
    if (phase === 'verify') {
      console.log(`verify: every encrypted value decrypts. Plaintext values remaining: ${plaintextLeft}`);
      if (plaintextLeft > 0 && flag('require-complete')) process.exitCode = 1;
    }
  } finally {
    await prisma.$disconnect();
  }
}

run().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
