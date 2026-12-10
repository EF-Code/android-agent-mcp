import assert from 'node:assert/strict';
import test from 'node:test';

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const fixture = 'me.efcode.mcpfixture';
const bin = process.env.MCP_EMULATOR_BIN;

test('packed MCP launches, observes and updates the isolated counter fixture', { timeout: 90_000 }, async () => {
  assert.ok(bin, 'Set MCP_EMULATOR_BIN to an installed package binary.');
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
    assert.ok(state.nodes.some((node) => node.text === 'Counter: ' + expected));
    return state.snapshotId;
  }

  try {
    await client.connect(transport);
    assert.ok(client.getServerVersion()?.version);
    const devices = await call('device_list');
    const authorized = devices.filter((device) => device.authorized);
    assert.equal(authorized.length, 1);
    assert.match(authorized[0].serial, /^emulator-\d+$/u);
    await call('device_select', { serial: authorized[0].serial });
    assert.equal((await call('device_info')).serial, authorized[0].serial);
    await call('app_launch', { package_name: fixture });
    const wait = await call('wait_for_ui', { package_name: fixture, timeout_ms: 10_000 });
    assert.equal(wait.matched, true);
    const snapshot = await assertCounter(0);
    const selector = { contentDescription: 'Increase fixture counter', clickable: true };
    assert.equal((await call('ui_find', { snapshot_id: snapshot, selector })).matches.length, 1);
    const capture = await client.callTool({ name: 'screen_capture', arguments: {} });
    assert.notEqual(capture.isError, true);
    assert.ok(capture.content.some((part) => part.type === 'image' && part.mimeType === 'image/png'));

    await call('ui_tap', { selector, snapshot_id: snapshot, verify_change: true });
    await assertCounter(1);
    const denied = await client.callTool({
      name: 'app_launch',
      arguments: { package_name: 'com.android.settings' },
    });
    const denial = denied.content.find((part) => part.type === 'text');
    assert.ok(denial);
    assert.equal(JSON.parse(denial.text).ok, false);
    await assertCounter(1);
  } finally {
    await client.close().catch(() => undefined);
    await transport.close().catch(() => undefined);
  }
});
