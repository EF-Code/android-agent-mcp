import assert from 'node:assert/strict';
import { test } from 'node:test';

import { latencyStats, summarizeVisualSamples } from '../../scripts/visual-benchmark-metrics.mjs';

test('uses nearest-rank percentiles without mutating measured samples', () => {
  const samples = [70, 5, 30, 20];
  assert.deepEqual(latencyStats(samples), {
    samples: 4,
    p50_ms: 20,
    p95_ms: 70,
    min_ms: 5,
    max_ms: 70,
  });
  assert.deepEqual(samples, [70, 5, 30, 20]);
  assert.equal(latencyStats([]), null);
  for (const invalid of [undefined, NaN, Infinity, -1]) {
    assert.throws(() => latencyStats([invalid]), /invalid latency/);
  }
});

test('separates fallback latency and reports incomparable frames and timeouts', () => {
  const samples = [
    {
      elapsed_ms: 5,
      round_trip_ms: 8,
      changed: true,
      timed_out: false,
      input_transport: 'scrcpy',
      frame_transport: 'scrcpy',
    },
    {
      elapsed_ms: 85,
      round_trip_ms: 100,
      changed: null,
      timed_out: false,
      input_transport: 'scrcpy',
      frame_transport: 'adb',
    },
    {
      elapsed_ms: 91,
      round_trip_ms: 103,
      changed: false,
      timed_out: true,
      input_transport: 'scrcpy',
      frame_transport: 'adb',
    },
  ];
  const report = summarizeVisualSamples(samples);
  assert.deepEqual(report.observation, {
    changed: 1,
    unchanged: 1,
    incomparable: 1,
    timed_out: 1,
  });
  assert.equal(report.server.p95_ms, 91);
  assert.equal(report.client.p95_ms, 103);
  assert.deepEqual(
    report.by_transport.map((group) => [
      group.input_transport,
      group.frame_transport,
      group.client.samples,
      group.client.p95_ms,
    ]),
    [
      ['scrcpy', 'scrcpy', 1, 8],
      ['scrcpy', 'adb', 2, 103],
    ],
  );
});
