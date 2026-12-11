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
if [[ "$(adb shell getprop ro.build.version.sdk | tr -d '\r')" = 37 ]]; then
  # The Android 17 image can report boot complete while Android services restart.
  deadline=$((SECONDS + 120))
  stable=0
  until (( stable >= 3 )); do
    current_user=$(adb shell cmd activity get-current-user 2>/dev/null | tr -d '\r' || true)
    provisioned=$(adb shell settings get global device_provisioned 2>/dev/null | tr -d '\r' || true)
    if [[ "$current_user" = 0 && "$provisioned" =~ ^[01]$ ]] &&
        adb shell cmd package path android 2>/dev/null | grep -q "^package:"; then
      stable=$((stable + 1))
    else
      stable=0
    fi
    if (( SECONDS >= deadline )); then
      adb logcat -b system -d -t 400 > "$RUNNER_TEMP/markor-evidence/android-boot-log.txt" || true
      echo "Android 17 framework services never became ready." >&2
      exit 1
    fi
    sleep 3
  done
  for attempt in 1 2 3 4; do
    if output=$(adb install "$apk" 2>&1); then printf '%s\n' "$output"; break; fi
    printf '%s\n' "$output" >&2
    if (( attempt == 4 )) || ! grep -Eq 'Broken pipe|before system providers are installed|Can.t find service: package|DeadObjectException' <<< "$output"; then
      adb logcat -b system -d -t 400 > "$RUNNER_TEMP/markor-evidence/android-install-log.txt" || true
      exit 1
    fi
    sleep 5
  done
else
  adb install "$apk"
fi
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
