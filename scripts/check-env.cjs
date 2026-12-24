#!/usr/bin/env node
/**
 * Validates an environment file against the repository template (.env.example) so that a new environment
 * (local, staging, production) is not rebuilt by hand from memory.
 *
 *   node scripts/check-env.cjs apps/api/.env                 # compare to .env.example
 *   node scripts/check-env.cjs apps/api/.env --production    # also enforce production-only requirements
 *
 * Exit code 1 when there are errors (missing keys, unreplaced placeholders, unsafe production settings).
 * Secrets are never printed. Each variable also accepts NAME_FILE=/path (Docker/K8s secrets), as in the template.
 */
const fs = require('fs');
const path = require('path');

function parse(file) {
  const out = new Map();
  for (const raw of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const i = line.indexOf('=');
    if (i < 1) continue;
    const key = line.slice(0, i).trim();
    let val = line.slice(i + 1).trim();
    // strip trailing inline comment for unquoted values
    if (!/^["']/.test(val)) val = val.replace(/\s+#.*$/, '');
    if (/^(["']).*\1$/.test(val)) val = val.slice(1, -1);
    out.set(key, val);
  }
  return out;
}

const args = process.argv.slice(2);
const production = args.includes('--production');
const target = args.find((a) => !a.startsWith('--'));
if (!target) {
  console.error('usage: node scripts/check-env.cjs <env-file> [--production] [--template <file>]');
  process.exit(2);
}
const tplIdx = args.indexOf('--template');
const templatePath = path.resolve(tplIdx >= 0 ? args[tplIdx + 1] : path.join(__dirname, '..', '.env.example'));
if (!fs.existsSync(target)) {
  console.error(`env file not found: ${target}`);
  process.exit(2);
}

const template = parse(templatePath);
const env = parse(path.resolve(target));
const PLACEHOLDER = /REPLACE_WITH|\[PASSWORD\]|\[PROJECT-REF\]|changeme/i;
const isSet = (k) => (env.has(k) && env.get(k) !== '') || (env.has(`${k}_FILE`) && env.get(`${k}_FILE`) !== '');

const errors = [];
const warnings = [];

// Optional-by-design (empty in the template, or only meaningful in some setups)
const OPTIONAL_EMPTY = new Set(['SENTRY_DSN', 'GITHUB_REPO', 'GITHUB_TOKEN']);

for (const [key, tplVal] of template) {
  if (!env.has(key) && !env.has(`${key}_FILE`)) {
    errors.push(`missing: ${key}`);
    continue;
  }
  if (!isSet(key)) {
    if (tplVal !== '' && !OPTIONAL_EMPTY.has(key)) errors.push(`empty: ${key}`);
    continue;
  }
  if (PLACEHOLDER.test(env.get(key) ?? '')) errors.push(`placeholder not replaced: ${key}`);
}

if (production) {
  const need = ['JWT_SIGNING_KEY', 'DATA_ENCRYPTION_KEYS', 'BLIND_INDEX_KEY'];
  for (const k of need) if (!isSet(k)) errors.push(`production requires: ${k} (node scripts/generate-security-keys.cjs)`);
  if ((env.get('NODE_ENV') ?? '') !== 'production') errors.push('production: NODE_ENV must be "production"');
  if ((env.get('MFA_ENFORCEMENT') ?? 'hard') === 'off') errors.push('production: MFA_ENFORCEMENT must not be "off"');
  if ((env.get('PASSWORD_BREACH_CHECK') ?? 'enforce') === 'off') warnings.push('PASSWORD_BREACH_CHECK is "off"');
  if ((env.get('RATE_LIMIT_ENABLED') ?? 'true') !== 'true') errors.push('production: RATE_LIMIT_ENABLED must be "true"');
  if (isSet('JWT_ACCEPT_LEGACY_HS256') && env.get('JWT_ACCEPT_LEGACY_HS256') === 'true')
    warnings.push('JWT_ACCEPT_LEGACY_HS256=true — keep for one deploy only');
  if (!isSet('METRICS_TOKEN')) warnings.push('METRICS_TOKEN is not set — /metrics should not be publicly readable');
  if (!isSet('SENTRY_DSN')) warnings.push('SENTRY_DSN is empty — production errors will not be reported');
  const cors = env.get('CORS_ORIGINS') ?? '';
  if (/localhost|127\.0\.0\.1/.test(cors)) errors.push('production: CORS_ORIGINS still contains localhost');
  if (/sandbox\.smtp\.mailtrap\.io/.test(env.get('SMTP_HOST') ?? '')) errors.push('production: SMTP_HOST is the Mailtrap sandbox');
  const db = env.get('DATABASE_URL') ?? '';
  if (db && !/:6543\b/.test(db)) warnings.push('DATABASE_URL does not use the pooler port 6543');
}

const unknown = [...env.keys()].filter((k) => !template.has(k) && !template.has(k.replace(/_FILE$/, '')));
if (unknown.length) warnings.push(`not in template (ok if intentional): ${unknown.join(', ')}`);

for (const w of warnings) console.warn(`WARN  ${w}`);
for (const e of errors) console.error(`ERROR ${e}`);
console.log(`\n${path.basename(target)}: ${errors.length} error(s), ${warnings.length} warning(s)${production ? ' [production profile]' : ''}`);
process.exit(errors.length ? 1 : 0);
