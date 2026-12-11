#!/usr/bin/env bash
set -euo pipefail
: "${RUNNER_TEMP:?Requires a disposable runner with a single emulator}"
adb install "$RUNNER_TEMP/android-agent-fixture/fixture.apk"
mkdir -p "$RUNNER_TEMP/packed"
npm pack --ignore-scripts --pack-destination "$RUNNER_TEMP/packed"
npm install --prefix "$RUNNER_TEMP/packed" --ignore-scripts --no-audit --no-fund "$RUNNER_TEMP"/packed/*.tgz
export MCP_EMULATOR_BIN="$RUNNER_TEMP/packed/node_modules/android-agent-mcp/dist/index.js"
export MCP_EMULATOR_EVIDENCE="$RUNNER_TEMP/android-mcp-evidence/normal"
node --test tests/fixtures/emulator/packed-mcp.test.mjs

adb shell am force-stop me.efcode.mcpfixture
export MCP_EMULATOR_EVIDENCE="$RUNNER_TEMP/android-mcp-evidence/fault-control"
if MCP_EMULATOR_DEMO_FAULT=1 node --test tests/fixtures/emulator/packed-mcp.test.mjs; then
  echo "The intentional failed assertion did not fail the flow" >&2
  exit 1
fi
node --input-type=module - "$MCP_EMULATOR_EVIDENCE/report.json" <<'JS'
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const report = JSON.parse(readFileSync(process.argv[2], 'utf8'));
assert.equal(report.status, 'failed');
assert.equal(report.steps.at(-1)?.id, 'check-counter-after-tap');
assert.match(report.steps.at(-1)?.message ?? '', /Counter label did not match/);
assert.ok(report.screenshots?.before && report.screenshots?.after);
JS
if [[ -n "${GITHUB_STEP_SUMMARY:-}" ]]; then
  printf '%s\n' '### Android regression evidence' '' \
    'The normal flow passed. The intentional mismatch failed at its expected assertion.' \
    'The run artifact contains before/after screenshots and a JSON step report for each flow.' >> "$GITHUB_STEP_SUMMARY"
fi
