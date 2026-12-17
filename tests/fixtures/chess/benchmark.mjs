import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const pkg = 'me.efcode.chessbench';
const serial = process.env.ANDROID_SERIAL;
const out = process.env.CHESS_EVIDENCE;
assert.match(serial ?? '', /^emulator-\d+$/u);
assert.ok(out && process.env.MCP_EMULATOR_BIN);
const line = (await readFile(new URL('./immortal.uci', import.meta.url), 'utf8'))
  .trim()
  .split(/\s+/u);
assert.equal(line.length, 45);
const exec = promisify(execFile);
const adb = async (args, encoding = 'utf8') =>
  (
    await exec('adb', ['-s', serial, ...args], {
      encoding,
      timeout: 15_000,
      maxBuffer: 4_000_000,
    })
  ).stdout;
const transport = new StdioClientTransport({
  command: process.execPath,
  args: [process.env.MCP_EMULATOR_BIN],
  stderr: 'inherit',
  env: {
    PATH: process.env.PATH ?? '',
    HOME: process.env.HOME ?? '',
    ANDROID_AGENT_MCP_ALLOWED_PACKAGES: pkg,
    ANDROID_AGENT_MCP_MIRROR_AUTO_START: 'false',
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
const report = {
  schemaVersion: 1,
  scenario: 'immortal-game-replay',
  fixtureClockMsPerSide: 300_000,
  sdk: (await adb(['shell', 'getprop', 'ro.build.version.sdk'])).trim(),
  fingerprint: (await adb(['shell', 'getprop', 'ro.build.fingerprint'])).trim(),
  games: [],
};
let mode;
try {
  await client.connect(transport);
  const devices = await call('device_list');
  assert.equal(devices.length, 1);
  assert.equal(devices[0].serial, serial);
  assert.equal(devices[0].authorized, true);
  await call('device_select', { serial });
  report.mcpVersion = client.getServerVersion()?.version;
  for (mode of ['adb-taps', 'mcp-taps', 'mcp-batch', 'mcp-visual']) {
    const calls = [],
      moves = [],
      visualTimings = [];
    await call('app_stop', { package_name: pkg });
    await call('app_launch', { package_name: pkg });
    const board = await call('ui_dump');
    assert.equal(board.foreground.packageName, pkg);
    const squares = new Map();
    for (const file of 'abcdefgh') {
      for (const rank of '12345678') {
        const square = file + rank;
        squares.set(
          square,
          point(board, (n) => n.contentDescription === 'square ' + square),
        );
      }
    }
    const start = point(board, (n) => n.contentDescription === 'Start chess benchmark');
    let sid;
    if (mode === 'mcp-visual') {
      sid = (
        await call(
          'visual_control_start',
          {
            coordinate_space: 'device_pixels',
            frame_format: 'jpeg',
          },
          true,
        )
      ).session_id;
    }
    // Clear only the disposable emulator's log before each replay.
    await adb(['logcat', '-c']);
    await rawTap(start);
    for (const move of line) {
      const a = squares.get(move.slice(0, 2)),
        b = squares.get(move.slice(2, 4));
      const actions = [a, b].map((p) => ({ type: 'tap', ...p }));
      await timed(moves, async () => {
        if (mode === 'mcp-visual') {
          const info = await timed(calls, () =>
            call(
              'visual_control_action',
              {
                session_id: sid,
                actions,
                inter_action_delay_ms: 0,
                settle_ms: 0,
                wait_for_change_ms: 0,
                stable_ms: 0,
              },
              true,
            ),
          );
          visualTimings.push({
            input: info.input_transport,
            frame: info.frame_transport,
            timingMs: info.timing_ms,
          });
        } else if (mode === 'mcp-batch') {
          await timed(calls, () =>
            call('screen_input_sequence', {
              actions,
              inter_action_delay_ms: 0,
              settle_ms: 0,
              verify_change: false,
            }),
          );
        } else {
          for (const p of [a, b]) {
            await timed(calls, () => (mode === 'adb-taps' ? rawTap(p) : call('screen_tap', p)));
          }
        }
      });
    }
    if (sid) await call('visual_control_stop', { session_id: sid });
    const logs = await adb(['logcat', '-d', '-v', 'raw', '-s', 'ChessInputBench:I']);
    await writeFile(join(out, mode + '.log'), logs);
    assert.doesNotMatch(logs, /^(FLAG|REJECT) /mu);
    const started = Number(logs.match(/^START (\d+)\s*$/mu)?.[1]);
    assert.ok(started > 0);
    const selected = [...logs.matchAll(/^SELECT (\d+) (\d+)\s*$/gmu)];
    const accepted = [...logs.matchAll(/^MOVE (\d+) (\w+) (\d+) (\d+) (\d+) (\d+)\s*$/gmu)];
    assert.deepEqual(
      accepted.map((m) => m[2]),
      line,
    );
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
      mode,
      completedPlies: accepted.length,
      rejectedTaps: 0,
      hostSingleTap: mode.endsWith('-taps') ? stats(calls) : null,
      hostTwoTapMove: stats(moves),
      deviceFromTapToAcceptedMove: stats(
        accepted.map((m, i) => Number(m[3]) - Number(selected[i][2])),
      ),
      elapsedClockMs: Number(final[3]) - started,
      whiteRemainingMs: Number(final[5]),
      blackRemainingMs: Number(final[6]),
      visualTransports: [...new Set(visualTimings.map((m) => m.input + '/' + m.frame))],
      samples: {
        hostCallsMs: calls,
        hostMovesMs: moves,
        visualTimings,
        deviceTurnsMs: accepted.map((m) => Number(m[4])),
      },
    };
    assert.equal(
      result.elapsedClockMs + result.whiteRemainingMs + result.blackRemainingMs,
      600_000,
    );
    report.games.push(result);
    console.log(JSON.stringify({ ...result, samples: undefined }));
  }
} catch (error) {
  report.failedMode = mode;
  report.error = String(error);
  await writeFile(
    join(out, 'failure-log.txt'),
    await adb(['logcat', '-d', '-v', 'raw', '-s', 'ChessInputBench:I']).catch(String),
  );
  await writeFile(
    join(out, 'failure-ui.json'),
    JSON.stringify(await call('ui_dump').catch(String), null, 2),
  );
  throw error;
} finally {
  await writeFile(join(out, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  await client.close().catch(() => undefined);
  await transport.close().catch(() => undefined);
}
