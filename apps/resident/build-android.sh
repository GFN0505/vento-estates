#!/bin/sh
# Builds the Android app on this computer: ./build-android.sh debug|release. See docs/RUNBOOK.md.
# It never downloads Android tools by itself. Gradle still fetches the libraries the app needs.
set -eu
cd "$(dirname "$0")"
case "${1:-}" in
  debug) task=assembleDebug NODE_ENV=development ;;
  release)
    task=assembleRelease NODE_ENV=production
    # The app checks this too, and would close as soon as it opened.
    case "${EXPO_PUBLIC_API_URL:-}" in
      https:// | https://*[/?#@[:space:]]*) right=no ;;
      https://*) right=yes ;;
      *) right=no ;;
    esac
    if [ $right = no ]; then
      echo "Set EXPO_PUBLIC_API_URL to https:// and a host, with nothing after it." >&2
      exit 1
    fi
    # Gradle doesn't know that the address is part of this, and would keep an old one.
    rm -rf android/app/build/generated/assets/react/release ;;
  *) echo "Say debug or release." >&2; exit 1 ;;
esac

tools="$HOME/.vento-living-android"
export NODE_ENV EXPO_NO_TELEMETRY=1
export JAVA_HOME="$tools/jdk-17/Contents/Home" GRADLE_USER_HOME="$tools/gradle"
export ANDROID_HOME="${ANDROID_HOME:-$HOME/Library/Android/sdk}"

# Making the project again means building everything again, so only after a change that needs it.
made=android/settings.gradle
if [ ! -e $made ] || [ app.config.ts -nt $made ] || [ package.json -nt $made ]; then
  CI=1 pnpm exec expo prebuild --platform android --clean --no-install
fi
cd android
# The address is set because React Native would otherwise put this computer's own in the app.
nice -n 10 ./gradlew ":app:$task" --init-script ../one-toolset.gradle --max-workers=4 \
  -Pandroid.builder.sdkDownload=false -Porg.gradle.java.installations.auto-download=false \
  -PreactNativeArchitectures=arm64-v8a \
  -PreactNativeDevServerIp=localhost -PreactNativeDevServerPort=8091
if [ "$1" = release ] &&
  ! unzip -p app/build/outputs/apk/release/app-release.apk assets/index.android.bundle |
    LC_ALL=C grep -aqF "$EXPO_PUBLIC_API_URL"; then
  echo "This build doesn't have the address $EXPO_PUBLIC_API_URL. Don't use it." >&2
  exit 1
fi
echo "Built $(pwd)/app/build/outputs/apk/$1/app-$1.apk"
