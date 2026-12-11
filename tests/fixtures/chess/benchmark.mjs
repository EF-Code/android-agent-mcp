import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { createInterface } from 'node:readline';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const pkg = 'me.efcode.chessbench';
const serial = process.env.ANDROID_SERIAL;
const out = process.env.CHESS_EVIDENCE;
assert.match(serial ?? '', /^emulator-\d+$/u);
assert.ok(out && process.env.MCP_EMULATOR_BIN);
const line = (await readFile(new URL('./immortal.uci', import.meta.url), 'utf8')).trim().split(/\s+/u);
assert.equal(line.length, 45);
const exec = promisify(execFile);
const adb = async (args, encoding = 'utf8') => (await exec('adb', ['-s', serial, ...args], {
  encoding, timeout: 15_000, maxBuffer: 4_000_000,
})).stdout;
const transport = new StdioClientTransport({
  command: process.execPath,
  args: [process.env.MCP_EMULATOR_BIN],
  stderr: 'inherit',
  env: {
    PATH: process.env.PATH ?? '',
    HOME: process.env.HOME ?? '',
    ANDROID_AGENT_MCP_ALLOWED_PACKAGES: pkg,
    ANDROID_AGENT_MCP_MIRROR_AUTO_START: 'false',
    ANDROID_AGENT_MCP_SCRCPY_SERVER_PATH: process.env.ANDROID_AGENT_MCP_SCRCPY_SERVER_PATH ?? '',
  },
});
const client = new Client({ name: 'chess-input-benchmark', version: '1.0.0' });
async function call(name, args = {}, frame = false) {
  const result = await client.callTool({ name, arguments: args });
  const part = result.content.find((p) => p.type === 'text');
  assert.ok(part, name);
  const e = JSON.parse(part.text);
  assert.equal(e.ok, true, name + ': ' + JSON.stringify(e.error));
  if (frame) assert.ok(result.content.some((p) => p.type === 'image' && p.data.length > 0));
  return e.data;
}
function point(snapshot, predicate) {
  const found = snapshot.nodes.filter((p) => p.packageName === pkg && predicate(p));
  assert.equal(found.length, 1);
  const { x, y } = found[0].center;
  return { x, y };
}
async function timed(arr, run) {
  const then = performance.now();
  const value = await run();
  arr.push(performance.now() - then);
  return value;
}
function stats(xs) {
  assert.ok(xs.length);
  const sorted = xs.slice().sort((a, b) => a - b);
  const at = (p) => Math.round(sorted[Math.ceil(p * sorted.length) - 1] * 100) / 100;
  return { n: xs.length, p50Ms: at(0.5), p95Ms: at(0.95), maxMs: at(1) };
}
const rawTap = ({ x, y }) => adb(['shell', 'input', 'tap', String(x), String(y)]);
// One continuous app-log observer, not a fresh ADB poll on the hot path.
function watchMoves() {
  const log = spawn('adb', ['-s', serial, 'logcat', '-v', 'raw', '-s', 'ChessInputBench:I'],
    { stdio: ['ignore', 'pipe', 'inherit'] });
  const seen = new Map(), waiting = new Map();
  let failure = null;
  const lines = createInterface({ input: log.stdout });
  lines.on('line', (line) => {
    const m = /^MOVE (\d+) (\w+) /u.exec(line);
    if (!m) return;
    const index = Number(m[1]);
    const record = { move: m[2], receivedAt: performance.now() };
    seen.set(index, record);
    waiting.get(index)?.resolve(record);
  });
  function fail(error) {
    failure = error;
    for (const waiter of waiting.values()) waiter.reject(error);
  }
  log.on('error', fail);
  log.on('exit', () => fail(new Error('App receipt stream exited')));
  return {
    receive(index) {
      if (failure) return Promise.reject(failure);
      if (seen.has(index)) return Promise.resolve(seen.get(index));
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          waiting.delete(index);
          reject(new Error('No app receipt for ply ' + index));
        }, 5_000);
        waiting.set(index, {
          resolve(value) { clearTimeout(timer); waiting.delete(index); resolve(value); },
          reject(error) { clearTimeout(timer); waiting.delete(index); reject(error); },
        });
      });
    },
    close() { lines.close(); log.kill(); },
  };
}
const report = {
  schemaVersion: 1,
  scenario: 'immortal-game-replay',
  fixtureClockMsPerSide: 300_000,
  sdk: (await adb(['shell', 'getprop', 'ro.build.version.sdk'])).trim(),
  fingerprint: (await adb(['shell', 'getprop', 'ro.build.fingerprint'])).trim(),
  games: [],
};
let mode, receipt;
try {
  await client.connect(transport);
  const devices = await call('device_list');
  assert.equal(devices.length, 1);
  assert.equal(devices[0].serial, serial);
  assert.equal(devices[0].authorized, true);
  await call('device_select', { serial });
  report.mcpVersion = client.getServerVersion()?.version;
  for (mode of ['adb-taps', 'mcp-taps', 'mcp-batch', 'mcp-scrcpy', 'mcp-visual', 'mcp-scrcpy-repeat']) {
    const direct = mode.startsWith('mcp-scrcpy');
    const calls = [], moves = [], visualTimings = [], appReceipts = [], foregroundCheck = [];
    await call('app_stop', { package_name: pkg });
    await call('app_launch', { package_name: pkg });
    const board = await call('ui_dump');
    assert.equal(board.foreground.packageName, pkg);
    const squares = new Map();
    for (const file of 'abcdefgh') {
      for (const rank of '12345678') {
        const square = file + rank;
        squares.set(square, point(board, (n) => n.contentDescription === 'square ' + square));
      }
    }
    const start = point(board, (n) => n.contentDescription === 'Start chess benchmark');
    // Mirror the production window lookup and activity fallback; also find
    // whether the narrower display dump can report the exact focused package.
    let focusFallbacks = 0;
    const displayCheck = [];
    let displayMatches = 0;
    if (direct) {
      for (let i = 0; i < 30; i++) {
        await timed(foregroundCheck, async () => {
          const focus = await adb([
            'shell', 'sh', '-c', '\'dumpsys window windows | grep -m 1 "mCurrentFocus=" || true\'',
          ]);
          const component = /mCurrentFocus=Window\{[^}]*\s([A-Za-z0-9_.$]+)\//u.exec(focus);
          if (component) {
            assert.equal(component[1], pkg);
          } else {
            focusFallbacks++;
            const activity = await adb(['shell', 'dumpsys', 'activity', 'activities']);
            assert.ok(activity.includes(pkg), 'Could not confirm fixture activity in diagnostic');
          }
        });
        const display = await timed(displayCheck, () => adb([
          'shell', 'sh', '-c', '\'dumpsys window displays | grep -E "mDisplayId=|mCurrentFocus=" || true\'',
        ]));
        const component = /mCurrentFocus=Window\{[^}]*\s([A-Za-z0-9_.$]+)\//u.exec(display);
        const displayIds = [...display.matchAll(/^\s*Display:\s+mDisplayId=(\d+)\b/gmu)].map((m) => m[1]);
        if (component?.[1] === pkg && displayIds.length === 1 && displayIds[0] === '0') displayMatches++;
        if (i === 0) console.log(JSON.stringify({ focusDisplayShape: display.split('\n').filter((l) => /mDisplayId=|mCurrentFocus=/.test(l)) }));
      }
    }
    let sid;
    if (mode === 'mcp-visual') {
      sid = (await call('visual_control_start', {
        coordinate_space: 'device_pixels', frame_format: 'jpeg',
      }, true)).session_id;
    }
    // Clear only the disposable emulator's log before each replay.
    await adb(['logcat', '-c']);
    receipt = watchMoves();
    if (direct) {
      const warm = await call('screen_input_sequence', {
        actions: [{ type: 'tap', ...start }], input_transport: 'scrcpy',
      });
      assert.equal(warm.input_transport, 'scrcpy');
    } else {
      await rawTap(start);
    }
    for (const [index, move] of line.entries()) {
      const requestedAt = performance.now();
      const a = squares.get(move.slice(0, 2)), b = squares.get(move.slice(2, 4));
      const actions = [a, b].map((p) => ({ type: 'tap', ...p }));
      await timed(moves, async () => {
        if (mode === 'mcp-visual') {
          const info = await timed(calls, () => call('visual_control_action', {
            session_id: sid, actions, inter_action_delay_ms: 0, settle_ms: 0,
            wait_for_change_ms: 0, stable_ms: 0,
          }, true));
          visualTimings.push({ input: info.input_transport, frame: info.frame_transport, timingMs: info.timing_ms });
        } else if (mode === 'mcp-batch' || direct) {
          const requested = direct ? 'scrcpy' : 'adb';
          const info = await timed(calls, () => call('screen_input_sequence', {
            actions, inter_action_delay_ms: 0, settle_ms: 0, verify_change: false,
            input_transport: requested,
          }));
          assert.equal(info.input_transport, requested);
        } else {
          for (const p of [a, b]) {
            await timed(calls, () => mode === 'adb-taps' ? rawTap(p) : call('screen_tap', p));
          }
        }
      });
      const applied = await receipt.receive(index + 1);
      assert.equal(applied.move, move);
      appReceipts.push(applied.receivedAt - requestedAt);
    }
    receipt.close();
    receipt = undefined;
    if (sid) await call('visual_control_stop', { session_id: sid });
    const logs = await adb(['logcat', '-d', '-v', 'raw', '-s', 'ChessInputBench:I']);
    await writeFile(join(out, mode + '.log'), logs);
    assert.doesNotMatch(logs, /^(FLAG|REJECT) /mu);
    const started = Number(logs.match(/^START (\d+)\s*$/mu)?.[1]);
    assert.ok(started > 0);
    const selected = [...logs.matchAll(/^SELECT (\d+) (\d+)\s*$/gmu)];
    const accepted = [...logs.matchAll(/^MOVE (\d+) (\w+) (\d+) (\d+) (\d+) (\d+)\s*$/gmu)];
    assert.deepEqual(accepted.map((m) => m[2]), line);
    assert.equal(selected.length, line.length);
    accepted.forEach((m, i) => {
      assert.equal(Number(m[1]), i + 1);
      assert.equal(Number(selected[i][1]), i + 1);
      assert.ok(Number(m[3]) >= Number(selected[i][2]));
    });
    const final = accepted.at(-1);
    const finalUi = await call('ui_dump');
    assert.ok(finalUi.nodes.some((n) => n.text?.includes('1-0 checkmate')));
    await writeFile(join(out, mode + '.png'), await adb(['exec-out', 'screencap', '-p'], 'buffer'));
    const result = {
      mode, completedPlies: accepted.length, rejectedTaps: 0,
      hostSingleTap: mode.endsWith('-taps') ? stats(calls) : null,
      hostTwoTapMove: stats(moves),
      hostAppReceipt: stats(appReceipts),
      hostBothResponseAndReceipt: stats(moves.map((ms, i) => Math.max(ms, appReceipts[i]))),
      focusedWindowCheck: foregroundCheck.length ? { ...stats(foregroundCheck), focusFallbacks } : null,
      displayFocusProbe: displayCheck.length ? { ...stats(displayCheck), displayMatches } : null,
      deviceFromTapToAcceptedMove: stats(accepted.map((m, i) => Number(m[3]) - Number(selected[i][2]))),
      elapsedClockMs: Number(final[3]) - started,
      whiteRemainingMs: Number(final[5]),
      blackRemainingMs: Number(final[6]),
      visualTransports: [...new Set(visualTimings.map((m) => m.input + '/' + m.frame))],
      samples: {
        hostCallsMs: calls, hostMovesMs: moves, visualTimings, appReceipts, foregroundCheck,
        deviceTurnsMs: accepted.map((m) => Number(m[4])),
      },
    };
    result.under50msP95 = result.hostBothResponseAndReceipt.p95Ms < 50;
    assert.equal(result.elapsedClockMs + result.whiteRemainingMs + result.blackRemainingMs, 600_000);
    report.games.push(result);
    console.log(JSON.stringify({ ...result, samples: undefined }));
  }
  await call('app_stop', { package_name: pkg });
  await adb(['shell', 'input', 'keyevent', 'HOME']);
  const denied = await client.callTool({
    name: 'screen_input_sequence',
    arguments: { actions: [{ type: 'tap', x: 10, y: 10 }], input_transport: 'scrcpy' },
  });
  const denial = JSON.parse(denied.content.find((p) => p.type === 'text').text);
  assert.equal(denial.ok, false);
  assert.match(JSON.stringify(denial.error), /policy|not_allowed|denied|not on the allowlist/iu);
  report.offScopeInputRejected = true;
  console.log(JSON.stringify({ offScopeInputRejected: true, code: denial.error.code }));
} catch (error) {
  report.failedMode = mode;
  report.error = String(error);
  await writeFile(join(out, 'failure-log.txt'), await adb(['logcat', '-d', '-v', 'raw', '-s', 'ChessInputBench:I']).catch(String));
  await writeFile(join(out, 'failure-ui.json'), JSON.stringify(await call('ui_dump').catch(String), null, 2));
  throw error;
} finally {
  receipt?.close();
  await writeFile(join(out, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  await client.close().catch(() => undefined);
  await transport.close().catch(() => undefined);
}
