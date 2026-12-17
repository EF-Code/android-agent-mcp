import type { ForegroundApp } from '../types.js';
import { AdbClient } from './client.js';

const FOCUSED_WINDOW_SCRIPT = '\'dumpsys window windows | grep -m 1 "mCurrentFocus=" || true\'';

export const DISPLAY_FOCUS_COMMAND =
  'dumpsys window displays | grep -E "mDisplayId=|mCurrentFocus=" || true';
const DISPLAY_FOCUS_SCRIPT = "'" + DISPLAY_FOCUS_COMMAND + "'";

export function parseSingleDisplayFocus(output: string): ForegroundApp | null {
  const records = output.split(/\r?\n/u);
  const displays = records.filter((line) => /^\s*Display:\s+mDisplayId=\d+\b/u.test(line));
  const focused = records.filter((line) => /^\s*mCurrentFocus=/u.test(line));
  // Do not substitute a per-display window for the global focused window
  // when there is more than one display or the dump format is unfamiliar.
  if (displays.length !== 1 || !/\bmDisplayId=0\b/u.test(displays[0]!) || focused.length !== 1) {
    return null;
  }
  const result = parseComponent(focused[0]!);
  return result.packageName === null ? null : result;
}

function parseComponent(output: string): ForegroundApp {
  const focused = /mCurrentFocus=Window\{[^}]*\s([A-Za-z0-9_.$]+)\/([A-Za-z0-9_.$]+)\}/u.exec(
    output,
  );
  const resumed =
    /(?:topResumedActivity|mFocusedApp)=ActivityRecord\{[^}]*\s(?:u\d+\s+)?([A-Za-z0-9_.$]+)\/([A-Za-z0-9_.$]+)(?:\s|\}|$)/u.exec(
      output,
    );
  const legacyResumed =
    /(?:mResumedActivity|ResumedActivity):.*?\s([A-Za-z0-9_.$]+)\/([A-Za-z0-9_.$]+)/u.exec(output);
  const match = focused ?? resumed ?? legacyResumed;
  if (match === null) return { packageName: null, activity: null, pid: null };
  const pidMatch = /\bpid=(\d+)\b/u.exec(output);
  return {
    packageName: match[1] ?? null,
    activity: match[2] ?? null,
    pid: pidMatch === null ? null : Number(pidMatch[1]),
  };
}

export class AdbForeground {
  constructor(private readonly adb: AdbClient) {}

  async read(serial: string, options: { preferSingleDisplay?: boolean; trace?: (stage: string, ms: number) => void } = {}): Promise<ForegroundApp> {
    let stageStart = options.trace ? performance.now() : 0;
    if (options.preferSingleDisplay === true) {
      const focus = await this.adb.text(
        this.adb.shell(serial, ['sh', '-c', DISPLAY_FOCUS_SCRIPT], { maxOutputBytes: 16_000 }),
      );
      options.trace?.('fallbackDisplayQueryMs', performance.now() - stageStart);
      stageStart = options.trace ? performance.now() : 0;
      const fast = parseSingleDisplayFocus(focus);
      options.trace?.('fallbackDisplayParseMs', performance.now() - stageStart);
      if (fast !== null) return fast;
    }
    // Filter on-device before crossing the ADB transport. OEM window dumps can
    // exceed hundreds of KiB even though the focused component is one line.
    stageStart = options.trace ? performance.now() : 0;
    const windows = await this.adb.text(
      this.adb.shell(serial, ['sh', '-c', FOCUSED_WINDOW_SCRIPT], {
        maxOutputBytes: 16_000,
      }),
    );
    options.trace?.('windowsQueryMs', performance.now() - stageStart);
    stageStart = options.trace ? performance.now() : 0;
    const parsed = parseComponent(windows);
    options.trace?.('windowsParseMs', performance.now() - stageStart);
    if (parsed.packageName !== null) return parsed;
    stageStart = options.trace ? performance.now() : 0;
    const activity = await this.adb.text(
      this.adb.shell(serial, ['dumpsys', 'activity', 'activities'], { maxOutputBytes: 1_000_000 }),
    );
    options.trace?.('activityQueryMs', performance.now() - stageStart);
    stageStart = options.trace ? performance.now() : 0;
    const result = parseComponent(activity);
    options.trace?.('activityParseMs', performance.now() - stageStart);
    return result;
  }
}

export { parseComponent as parseForegroundActivity };
