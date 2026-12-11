import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const fixture = 'me.efcode.mcpfixture';
const bin = process.env.MCP_EMULATOR_BIN;

test(
  'packed MCP launches, observes and updates the isolated counter fixture',
  { timeout: 90_000 },
  async () => {
    assert.ok(bin, 'Set MCP_EMULATOR_BIN to an installed package binary.');
    const output = process.env.MCP_EMULATOR_EVIDENCE;
    const apk = process.env.MCP_EMULATOR_APK;
    const report = {
      schemaVersion: 2,
      scenario: 'fixture-counter',
      run: process.env.MCP_EMULATOR_LABEL ?? 'manual',
      apkSha256: apk
        ? createHash('sha256')
            .update(await readFile(apk))
            .digest('hex')
        : null,
      testSha256: createHash('sha256')
        .update(await readFile(new URL(import.meta.url)))
        .digest('hex'),
      status: 'failed',
      steps: [],
    };
    if (output) await mkdir(output, { recursive: true });
    async function step(id, execute) {
      const start = performance.now();
      try {
        const detail = await execute();
        report.steps.push({
          id,
          status: 'passed',
          durationMs: Math.round(performance.now() - start),
        });
        return detail;
      } catch (error) {
        report.steps.push({
          id,
          status: 'failed',
          durationMs: Math.round(performance.now() - start),
          message: error instanceof Error ? error.message : String(error),
        });
        throw error;
      }
    }
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [bin],
      stderr: 'inherit',
      env: {
        PATH: process.env.PATH ?? '',
        HOME: process.env.HOME ?? '',
        ANDROID_AGENT_MCP_ALLOWED_PACKAGES: fixture,
        ANDROID_AGENT_MCP_MIRROR_AUTO_START: 'false',
      },
    });
    const client = new Client({ name: 'emulator-release-smoke', version: '1.0.0' });
    async function call(name, args = {}) {
      const result = await client.callTool({ name, arguments: args });
      const text = result.content.find((part) => part.type === 'text');
      assert.ok(text, name);
      const envelope = JSON.parse(text.text);
      assert.equal(envelope.ok, true, name + ': ' + JSON.stringify(envelope.error));
      return envelope.data;
    }
    async function assertCounter(expected) {
      const state = await call('ui_dump');
      assert.equal(state.foreground.packageName, fixture);
      const observed = state.nodes.find((node) => /^Counter: \d+$/u.test(node.text ?? ''))?.text;
      const expectedLabel = 'Counter: ' + expected;
      if (expected > 0)
        report.counterAfterTap = { expected: expectedLabel, observed: observed ?? null };
      assert.equal(observed, expectedLabel, 'Counter label did not match the expected value');
      return state.snapshotId;
    }

    async function capture(name) {
      const result = await client.callTool({ name: 'screen_capture', arguments: {} });
      assert.notEqual(result.isError, true);
      const image = result.content.find(
        (part) => part.type === 'image' && part.mimeType === 'image/png',
      );
      const text = result.content.find((part) => part.type === 'text');
      assert.ok(image && text, 'Expected an image and capture metadata');
      const bytes = Buffer.from(image.data, 'base64');
      assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
      const envelope = JSON.parse(text.text);
      assert.equal(envelope.ok, true);
      assert.ok(envelope.data.width > 0 && envelope.data.height > 0);
      const sha256 = createHash('sha256').update(bytes).digest('hex');
      assert.equal(envelope.data.sha256, sha256);
      if (output) {
        const file = name + '.png';
        await writeFile(join(output, file), bytes);
        report.screenshots ??= {};
        report.screenshots[name] = {
          file,
          sha256,
          width: envelope.data.width,
          height: envelope.data.height,
        };
      }
      return sha256;
    }

    try {
      await step('connect-and-select-emulator', async () => {
        await client.connect(transport);
        report.serverVersion = client.getServerVersion()?.version;
        assert.ok(report.serverVersion);
        const devices = await call('device_list');
        const authorized = devices.filter((device) => device.authorized);
        assert.equal(authorized.length, 1);
        assert.match(authorized[0].serial, /^emulator-\d+$/u);
        await call('device_select', { serial: authorized[0].serial });
        assert.equal((await call('device_info')).serial, authorized[0].serial);
      });
      await step('launch-fixture', async () => {
        await call('app_launch', { package_name: fixture });
        const wait = await call('wait_for_ui', { package_name: fixture, timeout_ms: 10_000 });
        assert.equal(wait.matched, true);
      });
      const snapshot = await step('check-initial-counter', () => assertCounter(0));
      const selector = { contentDescription: 'Increase fixture counter', clickable: true };
      await step('resolve-increment-button', async () => {
        assert.equal(
          (await call('ui_find', { snapshot_id: snapshot, selector })).matches.length,
          1,
        );
      });
      const before = await step('capture-before', () => capture('before'));

      await step('tap-increment', () =>
        call('ui_tap', { selector, snapshot_id: snapshot, verify_change: true }),
      );
      await step('capture-after', async () => {
        assert.notEqual(
          await capture('after'),
          before,
          'Expected different before and after screenshots',
        );
      });
      await step('check-counter-after-tap', () => assertCounter(1));

      await step('check-package-policy', async () => {
        const denied = await client.callTool({
          name: 'app_launch',
          arguments: { package_name: 'com.android.settings' },
        });
        const denial = denied.content.find((part) => part.type === 'text');
        assert.ok(denial);
        assert.equal(JSON.parse(denial.text).ok, false);
        await assertCounter(1);
      });
      report.status = 'passed';
    } finally {
      try {
        if (output)
          await writeFile(join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n');
      } finally {
        await client.close().catch(() => undefined);
        await transport.close().catch(() => undefined);
      }
    }
  },
);
