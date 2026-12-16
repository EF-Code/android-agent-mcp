function percentile(sorted, ratio) {
  return sorted[Math.ceil(sorted.length * ratio) - 1];
}

export function latencyStats(values) {
  if (values.length === 0) return null;
  if (values.some((value) => !Number.isFinite(value) || value < 0)) {
    throw new Error('Benchmark returned an invalid latency.');
  }
  const sorted = [...values].sort((left, right) => left - right);
  return {
    samples: sorted.length,
    p50_ms: percentile(sorted, 0.5),
    p95_ms: percentile(sorted, 0.95),
    min_ms: sorted[0],
    max_ms: sorted.at(-1),
  };
}

export function summarizeVisualSamples(samples) {
  const groups = new Map();
  const observation = { changed: 0, unchanged: 0, incomparable: 0, timed_out: 0 };
  for (const sample of samples) {
    if (sample.changed === true) observation.changed++;
    else if (sample.changed === false) observation.unchanged++;
    else if (sample.changed === null) observation.incomparable++;
    else throw new Error('Benchmark returned an invalid frame-change state.');
    if (sample.timed_out === true) observation.timed_out++;
    const key = JSON.stringify([sample.input_transport, sample.frame_transport]);
    const group = groups.get(key) ?? [];
    group.push(sample);
    groups.set(key, group);
  }
  return {
    server: latencyStats(samples.map((sample) => sample.elapsed_ms)),
    client: latencyStats(samples.map((sample) => sample.round_trip_ms)),
    observation,
    by_transport: [...groups].map(([key, group]) => {
      const [input_transport, frame_transport] = JSON.parse(key);
      return {
        input_transport,
        frame_transport,
        server: latencyStats(group.map((sample) => sample.elapsed_ms)),
        client: latencyStats(group.map((sample) => sample.round_trip_ms)),
      };
    }),
  };
}
