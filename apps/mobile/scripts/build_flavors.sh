#!/usr/bin/env bash
# Build release APKs: the all-in-one app and/or the per-level apps.
# Usage: scripts/build_flavors.sh [full|sda|dc|cdc|team|all-flavors] [extra flutter args...]
# Example: scripts/build_flavors.sh all-flavors --dart-define=API_BASE_URL=https://api.example.gov.lk
set -euo pipefail
cd "$(dirname "$0")/.."

target="${1:-all-flavors}"; shift || true
if [ "$target" = "all-flavors" ]; then flavors=(full sda dc cdc team); else flavors=("$target"); fi

for f in "${flavors[@]}"; do
  echo "==> building $f"
  flutter build apk --release --flavor "$f" --dart-define=FLAVOR="$f" "$@"
  mkdir -p build/dist
  cp "build/app/outputs/flutter-apk/app-$f-release.apk" "build/dist/grs-$f.apk"
done
echo "APKs in build/dist/"
