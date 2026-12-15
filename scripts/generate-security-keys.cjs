#!/usr/bin/env node
/**
 * Generates the key material the API needs (nothing here is stored or sent anywhere).
 *
 *   node scripts/generate-security-keys.cjs [--alg RS256|ES256] [--kid 2026-12]
 *
 * Prints lines for a secrets manager (Doppler / Infisical / Vault / SOPS / Docker
 * secrets, see docs/runbooks/key-rotation.md). Multi-line values are printed both as
 * a file-friendly PEM and as a single-line "\n"-escaped value for .env files.
 */
const crypto = require('crypto');

const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const alg = opt('alg', 'RS256').toUpperCase();
const kid = opt('kid', new Date().toISOString().slice(0, 7));
if (!['RS256', 'ES256'].includes(alg)) {
  console.error('--alg must be RS256 or ES256');
  process.exit(1);
}

const { privateKey, publicKey } =
  alg === 'RS256'
    ? crypto.generateKeyPairSync('rsa', { modulusLength: 3072 })
    : crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
const privPem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
const pubPem = publicKey.export({ type: 'spki', format: 'pem' }).toString();
const oneLine = (pem) => pem.trim().replace(/\n/g, '\\n');

console.log('# ---- Access-token signing key (keep PRIVATE in the secrets manager) ----');
console.log(`JWT_ALGORITHM=${alg}`);
console.log(`JWT_SIGNING_KID=${kid}`);
console.log(`JWT_SIGNING_KEY="${oneLine(privPem)}"`);
console.log('');
console.log('# ---- Public half (safe to share; goes into JWT_VERIFY_PUBLIC_KEYS when this key is retired) ----');
console.log(JSON.stringify({ kid, pem: pubPem }));
console.log('');
console.log('# ---- Field encryption key-encryption key (32 bytes). Format: kid:base64 ----');
console.log(`DATA_ENCRYPTION_KEYS=${kid}:${crypto.randomBytes(32).toString('base64')}`);
console.log('# ---- Blind index key for searchable encrypted fields ----');
console.log(`BLIND_INDEX_KEY=${crypto.randomBytes(32).toString('base64')}`);
console.log('# ---- Prometheus scrape token ----');
console.log(`METRICS_TOKEN=${crypto.randomBytes(24).toString('base64url')}`);
