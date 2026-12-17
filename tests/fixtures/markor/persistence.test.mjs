import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const pkg = 'net.gsantner.markor';
const resource = (id) => pkg + ':id/' + id;
const quickNote = { resourceId: resource('nav_quicknote') };
const editor = { resourceId: resource('document__fragment__edit__highlighting_editor') };
const save = { resourceId: resource('action_save') };
const note = 'Markor persistence check 164';

test(
  'the signed Markor release preserves a QuickNote after process restart',
  { timeout: 210_000 },
  async () => {
    const bin = process.env.MCP_EMULATOR_BIN;
    const output = process.env.MARKOR_EVIDENCE;
    assert.ok(bin && output);
    const report = {
      schemaVersion: 1,
      scenario: 'markor-quicknote-persistence',
      package: pkg,
      appBuild: 164,
      apkSha256: process.env.MARKOR_APK_SHA256,
      status: 'failed',
      steps: [],
      screenshots: {},
    };
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [bin],
      stderr: 'inherit',
      env: {
        PATH: process.env.PATH ?? '',
        HOME: process.env.HOME ?? '',
        ANDROID_AGENT_MCP_ALLOWED_PACKAGES: pkg,
        ANDROID_AGENT_MCP_MIRROR_AUTO_START: 'false',
      },
    });
    const client = new Client({ name: 'markor-emulator-qa', version: '1.0.0' });

    async function step(id, operation) {
      const started = performance.now();
      try {
        const data = await operation();
        report.steps.push({
          id,
          status: 'passed',
          durationMs: Math.round(performance.now() - started),
        });
        return data;
      } catch (e) {
        report.steps.push({
          id,
          status: 'failed',
          durationMs: Math.round(performance.now() - started),
          message: String(e),
        });
        throw e;
      }
    }
    async function result(name, args = {}) {
      const response = await client.callTool({ name, arguments: args });
      const part = response.content.find((entry) => entry.type === 'text');
      assert.ok(part, name);
      const envelope = JSON.parse(part.text);
      assert.equal(envelope.ok, true, name + ': ' + JSON.stringify(envelope.error));
      return { data: envelope.data, content: response.content };
    }
    const call = async (name, args) => (await result(name, args)).data;
    async function visible(selector) {
      const observation = await call('wait_for_ui', {
        package_name: pkg,
        selector,
        timeout_ms: 12_000,
      });
      assert.equal(
        observation.matched,
        true,
        'Missing Markor element: ' + JSON.stringify(selector),
      );
      return observation.snapshot;
    }
    async function tap(snapshot, selector) {
      await call('ui_tap', { selector, snapshot_id: snapshot.snapshotId, verify_change: false });
    }
    async function dismissIntro() {
      for (let i = 0; i < 12; i++) {
        const snapshot = await call('ui_dump', {});
        assert.equal(snapshot.foreground.packageName, pkg);
        const intro = snapshot.nodes.some((n) => n.resourceId === resource('bottom'));
        const navigators = snapshot.nodes.filter((n) => {
          const id = n.resourceId?.split('/').at(-1);
          const description = n.contentDescription?.trim().toLowerCase();
          return (
            n.flags.enabled &&
            n.flags.clickable &&
            (['next', 'done', 'buttonNext', 'buttonDone'].includes(id) ||
              (intro && ['next', 'done'].includes(description)))
          );
        });
        const ok = snapshot.nodes.find(
          (n) => n.resourceId === 'android:id/button1' && /^(ok|okay)$/iu.test(n.text ?? ''),
        );
        const emulatorNotice = snapshot.nodes.find(
          (n) =>
            ['android:id/ok', 'com.android.systemui:id/ok'].includes(n.resourceId) &&
            n.text === 'Got it' &&
            n.flags.enabled &&
            n.flags.clickable,
        );
        if (emulatorNotice && /IntroActivity/u.test(snapshot.foreground.activity ?? '')) {
          // Acknowledge the OS's first-launch display notice without expanding the MCP package allowlist.
          const serial = process.env.ANDROID_SERIAL;
          assert.match(serial ?? '', /^emulator-\d+$/u);
          assert.ok(
            emulatorNotice.center &&
              ['android', 'com.android.systemui', pkg].includes(emulatorNotice.packageName),
          );
          const { x, y } = emulatorNotice.center;
          execFileSync('adb', ['-s', serial, 'shell', 'input', 'tap', String(x), String(y)], {
            timeout: 5_000,
          });
        } else if (ok) {
          await tap(snapshot, { nodeId: ok.nodeId });
        } else if (
          navigators.length === 1 &&
          /IntroActivity/u.test(snapshot.foreground.activity ?? '')
        ) {
          await tap(snapshot, { nodeId: navigators[0].nodeId });
        } else if (snapshot.nodes.some((n) => n.resourceId === quickNote.resourceId)) {
          return;
        } else {
          const nodes = snapshot.nodes
            .filter((n) => n.flags.clickable)
            .map((n) => [n.resourceId, n.contentDescription, n.text?.slice(0, 90)]);
          assert.fail(
            'Unexpected Markor launch view: ' + JSON.stringify([snapshot.foreground, nodes]),
          );
        }
      }
      assert.fail('Markor did not finish onboarding within 12 UI actions');
    }
    async function openEditor() {
      await dismissIntro();
      await tap(await visible(quickNote), quickNote);
      return await visible(editor);
    }
    async function capture(label) {
      const image = await result('screen_capture');
      const part = image.content.find((c) => c.type === 'image' && c.mimeType === 'image/png');
      assert.ok(part);
      const bytes = Buffer.from(part.data, 'base64');
      assert.equal(createHash('sha256').update(bytes).digest('hex'), image.data.sha256);
      await writeFile(join(output, label + '.png'), bytes);
      report.screenshots[label] = { sha256: image.data.sha256, file: label + '.png' };
    }
    try {
      await step('connect-and-select-disposable-emulator', async () => {
        await client.connect(transport);
        const devices = await call('device_list', {});
        assert.equal(devices.length, 1);
        assert.match(devices[0].serial, /^emulator-\d+$/u);
        assert.equal(devices[0].authorized, true);
        await call('device_select', { serial: devices[0].serial });
        report.mcpVersion = client.getServerVersion()?.version;
      });
      await step('launch-and-open-quicknote', async () => {
        await call('app_launch', { package_name: pkg });
        const snapshot = await openEditor();
        assert.ok(
          !snapshot.nodes.some(
            (node) => node.resourceId === editor.resourceId && node.text?.includes(note),
          ),
        );
        await capture('before-entry');
      });
      await step('type-and-save-note', async () => {
        await tap(await visible(editor), editor);
        await visible({ ...editor, focused: true });
        assert.equal((await call('text_type', { text: note })).character_count, note.length);
        await visible({ ...editor, text: note, textMode: 'contains' });
        await tap(await visible({ ...save, enabled: true }), save);
        await visible({ ...save, enabled: false });
        await capture('after-save');
      });
      await step('stop-relaunch-and-verify-note', async () => {
        assert.equal((await call('app_stop', { package_name: pkg })).stopped, true);
        await call('app_launch', { package_name: pkg });
        await openEditor();
        await visible({ ...editor, text: note, textMode: 'contains' });
        await capture('after-restart');
      });
      report.status = 'passed';
    } finally {
      try {
        await writeFile(join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n');
      } finally {
        await client.close().catch(() => undefined);
        await transport.close().catch(() => undefined);
      }
    }
  },
);
