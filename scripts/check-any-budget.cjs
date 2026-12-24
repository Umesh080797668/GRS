#!/usr/bin/env node
/**
 * Ratchet for explicit `any` in API production source.
 *
 *   node scripts/check-any-budget.cjs            # fail if the count exceeds the committed budget
 *   node scripts/check-any-budget.cjs --update   # lower the budget after you removed some (never raises it)
 *
 * The budget lives in apps/api/any-budget.json. The number may only go down: new code must not add `any`.
 */
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const apiDir = path.join(__dirname, '..', 'apps', 'api');
const budgetFile = path.join(apiDir, 'any-budget.json');

let raw;
try {
  raw = execFileSync('npx', ['eslint', 'src/**/*.ts', '-f', 'json'], { cwd: apiDir, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
} catch (e) {
  raw = e.stdout; // eslint exits non-zero when it reports errors; JSON is still on stdout
}
const results = JSON.parse(raw);
let count = 0;
const perFile = {};
for (const f of results) {
  const n = f.messages.filter((m) => m.ruleId === '@typescript-eslint/no-explicit-any').length;
  if (n) {
    count += n;
    perFile[path.relative(apiDir, f.filePath)] = n;
  }
}

const budget = fs.existsSync(budgetFile) ? JSON.parse(fs.readFileSync(budgetFile, 'utf8')).max : Infinity;

if (process.argv.includes('--update')) {
  const next = Math.min(budget, count);
  fs.writeFileSync(budgetFile, JSON.stringify({ max: next, note: 'Explicit any in apps/api/src (non-test). May only decrease.', byFile: perFile }, null, 2) + '\n');
  console.log(`any budget: ${budget === Infinity ? 'unset' : budget} -> ${next}`);
  process.exit(0);
}

console.log(`explicit any in apps/api/src: ${count} (budget ${budget})`);
if (count > budget) {
  console.error(`ERROR: ${count - budget} new explicit 'any' introduced. Use a real type or 'unknown' (see CONTRIBUTING.md).`);
  process.exit(1);
}
if (count < budget) console.log(`Tip: run with --update to lock in the improvement (${budget} -> ${count}).`);
