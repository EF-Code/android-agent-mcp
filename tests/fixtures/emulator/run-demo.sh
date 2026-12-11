#!/usr/bin/env bash
set -euo pipefail
: "${RUNNER_TEMP:?Requires a disposable runner with a single emulator}"
only_emulator=$(adb devices | awk 'NR>1 && NF { print $1 ":" $2 }')
if [[ ! "$only_emulator" =~ ^emulator-[0-9]+:device$ ]]; then
  echo "Expected exactly one authorised emulator and no other connected devices." >&2
  exit 1
fi
export ANDROID_SERIAL="${only_emulator%:device}"
fixture="$RUNNER_TEMP/android-agent-fixture"
evidence="$RUNNER_TEMP/android-mcp-evidence"
packed=$(mktemp -d "$RUNNER_TEMP/packed.XXXXXX")
npm pack --ignore-scripts --pack-destination "$packed"
npm install --prefix "$packed" --ignore-scripts --no-audit --no-fund "$packed"/*.tgz
export MCP_EMULATOR_BIN="$packed/node_modules/android-agent-mcp/dist/index.js"
run_case() {
  local label="$1" apk="$2" expected_exit="$3"
  adb install -r "$apk"
  adb shell am force-stop me.efcode.mcpfixture
  local status=0
  MCP_EMULATOR_LABEL="$label" MCP_EMULATOR_APK="$apk" MCP_EMULATOR_EVIDENCE="$evidence/$label" \
    node --test tests/fixtures/emulator/packed-mcp.test.mjs || status=$?
  if [[ "$status" != "$expected_exit" ]]; then
    printf '%s: expected exit %s, got %s\n' "$label" "$expected_exit" "$status" >&2
    return 1
  fi
}
run_case baseline "$fixture/baseline.apk" 0
run_case seeded "$fixture/seeded.apk" 1
run_case restored "$fixture/baseline.apk" 0
node tests/fixtures/emulator/verify-evidence.mjs "$evidence"
if [[ -n "${GITHUB_STEP_SUMMARY:-}" ]]; then
  printf '%s\n' '### Android regression evidence' '' \
    'One unchanged test passed on the reference APK, caught the double increment in the defective APK, and passed again after restoring the reference APK.' \
    'The run artifact contains both screenshots and the JSON report for each APK run.' >> "$GITHUB_STEP_SUMMARY"
fi
