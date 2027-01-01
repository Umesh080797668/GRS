#!/usr/bin/env node
/**
 * Migration safety lint ("expand, then contract").
 *
 * A deploy must never require downtime or break the previous app version that is
 * still serving traffic. Destructive or locking statements are therefore refused
 * unless the migration file carries an explicit, reasoned approval:
 *
 *   -- lint-allow: drop-column: column unused since app 1.4 (released 2026-11-02)
 *
 * Usage:  node scripts/check-migrations.mjs [--from 18] [dir]
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const args = process.argv.slice(2);
const fromIdx = args.indexOf('--from');
const from = fromIdx >= 0 ? Number(args[fromIdx + 1]) : 18;
const dir = args.filter((a, i) => !a.startsWith('--') && (fromIdx < 0 || i !== fromIdx + 1))[0] || 'apps/api/prisma/migrations';

const RULES = [
  { id: 'drop-table', re: /\bDROP\s+TABLE\b/i, why: 'removes data the previous app version may still read' },
  { id: 'drop-column', re: /\bDROP\s+COLUMN\b/i, why: 'breaks the previous app version still running during deploy' },
  { id: 'rename', re: /\bRENAME\s+(TO|COLUMN)\b/i, why: 'breaks the previous app version (add new, copy, switch, drop later)' },
  { id: 'set-not-null', re: /\bSET\s+NOT\s+NULL\b/i, why: 'full table scan under lock and rejects writes of the old app version' },
  { id: 'alter-type', re: /\bALTER\s+COLUMN\b[^;]*\bTYPE\b/i, why: 'may rewrite the table under an exclusive lock' },
  { id: 'truncate', re: /^\s*TRUNCATE\b/im, why: 'destroys data' },
  {
    id: 'create-index-blocking',
    re: /\bCREATE\s+(UNIQUE\s+)?INDEX\s+(?!CONCURRENTLY)(IF\s+NOT\s+EXISTS\s+)?"?\w+"?\s+ON\s+"?(clients|households)"?\b/i,
    why: 'blocks writes while building on a large table; use CREATE INDEX CONCURRENTLY (see migration 19)',
  },
];

let failures = 0;
for (const file of readdirSync(dir).filter((f) => /^\d+_.*\.sql$/.test(f)).sort()) {
  const n = Number(file.split('_')[0]);
  if (n < from) continue;
  const sql = readFileSync(join(dir, file), 'utf8');
  const allowed = new Map(
    [...sql.matchAll(/--\s*lint-allow:\s*([a-z-]+):\s*(\S.*)/g)].map((m) => [m[1], m[2]]),
  );
  const code = sql.replace(/--.*$/gm, '');
  for (const rule of RULES) {
    if (!rule.re.test(code)) continue;
    if (allowed.has(rule.id)) {
      console.log(`ok    ${file}: ${rule.id} approved (${allowed.get(rule.id)})`);
    } else {
      failures++;
      console.error(`FAIL  ${file}: ${rule.id}: ${rule.why}\n      add "-- lint-allow: ${rule.id}: <reason>" if this is the contract step of an expand/contract change`);
    }
  }
}
if (failures) {
  console.error(`\n${failures} migration safety problem(s).`);
  process.exit(1);
}
console.log('Migrations passed the safety lint.');
