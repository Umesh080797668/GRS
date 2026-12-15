#!/usr/bin/env bash
# Local security gate (free tools only). Run before every release: bash scripts/security-scan.sh
# Hosted equivalents live in .github/workflows/security.yml.
set -uo pipefail
cd "$(dirname "$0")/.."
fail=0

echo "--- [1/5] Migration safety (expand/contract) ---"
node scripts/check-migrations.mjs --from 17 || fail=1

echo "--- [2/5] Dependency vulnerabilities (pnpm audit, production deps, high+) ---"
pnpm audit --prod --audit-level high || { echo "pnpm audit reported high/critical issues"; fail=1; }

echo "--- [3/5] Lockfiles committed and in sync ---"
pnpm install --frozen-lockfile --ignore-scripts --lockfile-only >/dev/null 2>&1 \
  || { echo "pnpm-lock.yaml is out of date"; fail=1; }
git ls-files --error-unmatch apps/mobile/pubspec.lock >/dev/null 2>&1 \
  || { echo "apps/mobile/pubspec.lock is not committed"; fail=1; }

echo "--- [4/5] Secret scan (gitleaks, if installed) ---"
if command -v gitleaks >/dev/null 2>&1; then
  gitleaks detect --config .gitleaks.toml --no-banner --redact || fail=1
elif command -v docker >/dev/null 2>&1; then
  docker run --rm -v "$PWD:/repo" zricethezav/gitleaks:latest detect --source /repo --config /repo/.gitleaks.toml --no-banner --redact || fail=1
else
  echo "gitleaks not installed: skipped (install: https://github.com/gitleaks/gitleaks)"
fi

echo "--- [5/5] Known-vulnerable packages across npm + pub (osv-scanner, if installed) ---"
if command -v osv-scanner >/dev/null 2>&1; then
  osv-scanner --lockfile pnpm-lock.yaml --lockfile apps/mobile/pubspec.lock || fail=1
else
  echo "osv-scanner not installed: skipped (https://google.github.io/osv-scanner/)"
fi

if [ "$fail" -ne 0 ]; then
  echo "SECURITY SCAN FAILED"
  exit 1
fi
echo "Security scan passed."
