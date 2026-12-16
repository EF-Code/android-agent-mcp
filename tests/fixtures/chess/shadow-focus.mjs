// Diagnostics only. These records are never passed to the input policy.
const component = /^([A-Za-z0-9_.$]+)\/([A-Za-z0-9_.$]+)$/u;

function normalize(value) {
  const match = component.exec(value);
  if (!match) return null;
  const [, pkg, activity] = match;
  return pkg + '/' + (activity.startsWith('.') ? pkg + activity : activity);
}

export function windowComponent(line) {
  const match = /^\s*mCurrentFocus=Window\{\S+\s+u\d+\s+([^\s}]+)\}\s*$/u.exec(line);
  return match ? normalize(match[1]) : null;
}

export function dispatcherFocus(dump) {
  const lines = dump.split(/\r?\n/u).map((line) => line.trim()).filter(Boolean);
  const displays = lines.filter((line) => line.startsWith('FocusedDisplayId:'));
  const sections = lines.filter((line) => line.startsWith('FocusedWindows:'));
  if (displays.length !== 1 || sections.length !== 1 || sections[0] !== 'FocusedWindows:') {
    return null;
  }
  const display = /^FocusedDisplayId: (\d+)$/u.exec(displays[0]);
  if (!display) return null;
  const rows = new Map();
  for (const line of lines.slice(lines.indexOf(sections[0]) + 1)) {
    const row = /^displayId=(\d+), name='([^']*)'$/u.exec(line);
    if (!row || rows.has(row[1])) return null;
    rows.set(row[1], normalize(row[2]));
  }
  const focused = rows.get(display[1]);
  return focused ? { displayId: Number(display[1]), component: focused } : null;
}

const windowQuery = 'dumpsys window windows | grep -m 1 "mCurrentFocus=" || true';
const dispatcherQuery = `dumpsys input | awk '
  /^[[:space:]]*FocusedDisplayId:/ {print}
  /^[[:space:]]*FocusedWindows:/ {print; windows=1; next}
  windows && /^[[:space:]]*displayId=/ {print; next}
  windows {windows=0}
'`;

export async function measureShadowFocus(adb, pairs = 8) {
  const samples = [];
  async function read(query, parse) {
    const start = performance.now();
    try {
      const value = parse(await adb(['shell', query]));
      return { ms: performance.now() - start, value, error: false };
    } catch {
      return { ms: performance.now() - start, value: null, error: true };
    }
  }
  // A reference on each side screens out visibly changing focus. Each
  // reference after the first is also the first reference for the next pair.
  let prior = await read(windowQuery, windowComponent);
  for (let i = 0; i < pairs; i++) {
    const probe = await read(dispatcherQuery, dispatcherFocus);
    const after = await read(windowQuery, windowComponent);
    const stable = prior.value !== null && prior.value === after.value;
    samples.push({
      dispatcherMs: probe.ms,
      referenceMs: after.ms,
      stableReference: stable,
      eligible: probe.value !== null,
      agrees: stable && probe.value !== null ? prior.value === probe.value.component : null,
      displayId: probe.value?.displayId ?? null,
      transportError: probe.error || after.error || prior.error,
    });
    prior = after;
  }
  return samples;
}
