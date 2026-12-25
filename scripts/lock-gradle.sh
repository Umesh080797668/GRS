#!/usr/bin/env bash
# Regenerate the Android Gradle lockfile. Needs Flutter, JDK 17 and the Android SDK.
set -euo pipefail

cd "$(dirname "$0")/../apps/mobile"
flutter pub get
# Creates the git-ignored gradlew and local.properties.
flutter build apk --config-only
(cd android && ./gradlew :app:dependencies --write-locks)

test -s android/app/gradle.lockfile
echo "Done. Commit apps/mobile/android/app/gradle.lockfile"
