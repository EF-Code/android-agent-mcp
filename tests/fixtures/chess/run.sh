#!/usr/bin/env bash
set -euo pipefail
: "${RUNNER_TEMP:?Use a disposable runner}"
entry=$(adb devices | awk 'NR>1 && NF { print $1 ":" $2 }')
[[ "$entry" =~ ^emulator-[0-9]+:device$ ]] || { echo "Expected one disposable emulator" >&2; exit 1; }
export ANDROID_SERIAL="${entry%:device}"
export CHESS_EVIDENCE="$RUNNER_TEMP/chess-evidence"
mkdir -p "$CHESS_EVIDENCE"
adb install "$RUNNER_TEMP/chess-bench/fixture.apk"
packed=$(mktemp -d "$RUNNER_TEMP/chess-packed.XXXXXX")
npm pack --ignore-scripts --pack-destination "$packed"
npm install --prefix "$packed" --ignore-scripts --no-audit --no-fund "$packed"/*.tgz
export MCP_EMULATOR_BIN="$packed/node_modules/android-agent-mcp/dist/index.js"
node tests/fixtures/chess/benchmark.mjs
