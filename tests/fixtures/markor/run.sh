#!/usr/bin/env bash
set -euo pipefail
: "${RUNNER_TEMP:?Requires a disposable runner with one emulator}"
entry=$(adb devices | awk 'NR>1 && NF { print $1 ":" $2 }')
if [[ ! "$entry" =~ ^emulator-[0-9]+:device$ ]]; then
  echo "Expected exactly one authorised emulator and no other devices." >&2
  exit 1
fi
export ANDROID_SERIAL="${entry%:device}"
apk="$RUNNER_TEMP/markor.apk"
export MARKOR_APK_SHA256
MARKOR_APK_SHA256=$(sha256sum "$apk" | cut -d' ' -f1)
adb install "$apk"
adb shell dumpsys package net.gsantner.markor | grep 'versionCode=164 '
# Set only Markor's documented file access on this empty API 30+ test device.
adb shell appops set --uid net.gsantner.markor MANAGE_EXTERNAL_STORAGE allow
export MARKOR_EVIDENCE="$RUNNER_TEMP/markor-evidence"
mkdir -p "$MARKOR_EVIDENCE"
adb shell getprop ro.build.version.sdk > "$MARKOR_EVIDENCE/android-api.txt"
packed=$(mktemp -d "$RUNNER_TEMP/markor-packed.XXXXXX")
npm pack --ignore-scripts --pack-destination "$packed"
npm install --prefix "$packed" --ignore-scripts --no-audit --no-fund "$packed"/*.tgz
export MCP_EMULATOR_BIN="$packed/node_modules/android-agent-mcp/dist/index.js"
if ! node --test tests/fixtures/markor/persistence.test.mjs; then
  adb exec-out screencap -p > "$MARKOR_EVIDENCE/failure-screen.png" || true
  adb shell uiautomator dump /sdcard/markor-failure.xml >/dev/null && \
    adb pull /sdcard/markor-failure.xml "$MARKOR_EVIDENCE/failure-ui.xml" || true
  exit 1
fi
