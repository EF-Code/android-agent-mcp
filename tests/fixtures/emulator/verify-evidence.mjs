import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const folder = process.argv[2];
assert.ok(folder, 'Pass the emulator evidence directory');
const read = (label) => {
  const report = JSON.parse(readFileSync(join(folder, label, 'report.json'), 'utf8'));
  assert.equal(report.schemaVersion, 2);
  assert.equal(report.run, label);
  assert.match(report.testSha256, /^[a-f0-9]{64}$/u);
  assert.match(report.apkSha256, /^[a-f0-9]{64}$/u);
  for (const key of ['before', 'after']) {
    const png = report.screenshots[key];
    assert.equal(png.file, key + '.png');
    const bytes = readFileSync(join(folder, label, png.file));
    assert.equal(createHash('sha256').update(bytes).digest('hex'), png.sha256);
  }
  return report;
};

const baseline = read('baseline');
const seeded = read('seeded');
const restored = read('restored');
assert.equal(baseline.testSha256, seeded.testSha256);
assert.equal(baseline.testSha256, restored.testSha256);
assert.notEqual(baseline.apkSha256, seeded.apkSha256);
assert.equal(baseline.apkSha256, restored.apkSha256);
for (const report of [baseline, restored]) {
  assert.equal(report.status, 'passed');
  assert.deepEqual(report.counterAfterTap, { expected: 'Counter: 1', observed: 'Counter: 1' });
}
assert.equal(seeded.status, 'failed');
assert.equal(seeded.steps.at(-1)?.id, 'check-counter-after-tap');
assert.equal(seeded.steps.at(-1)?.status, 'failed');
assert.deepEqual(seeded.counterAfterTap, { expected: 'Counter: 1', observed: 'Counter: 2' });
console.log('Verified reference pass, seeded counter regression, and restored reference pass.');
