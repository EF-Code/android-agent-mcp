import assert from 'node:assert/strict';
import test from 'node:test';

import { calibrate, geometry, initialBoard, nextBoard } from './visual-board.mjs';
import { dispatcherFocus, measureShadowFocus, windowComponent } from './shadow-focus.mjs';
import { LatestBoardFrame } from './visual-stream.mjs';

const g = { x: 0, y: 0, width: 384, height: 384, pitch: 48 };
const glyphs = 'rnbqkpRNBQKP';
function image(board, decoration = false) {
  const pixels = Buffer.alloc(g.width * g.height);
  for (let i = 0; i < 64; i++) {
    const x = i % 8 * g.pitch, y = Math.floor(i / 8) * g.pitch;
    const light = (Math.floor(i / 8) + i % 8) % 2 === 0;
    for (let r = 0; r < g.pitch; r++) {
      const at = (y + r) * g.width + x;
      pixels.fill(light ? 215 : 150, at, at + g.pitch);
    }
    const c = glyphs.indexOf(board[i]);
    if (c < 0) continue;
    const col = 6 + c % 4 * 10;
    const row = 6 + Math.floor(c / 4) * 13;
    for (let r = row; r < row + 9; r++) {
      const at = (y + r) * g.width + x + col;
      pixels.fill(26, at, at + 8);
    }
  }
  if (decoration) pixels.fill(0, 0, 60);
  return pixels;
}

test('derives board crop from accessible square centers', () => {
  const centers = new Map();
  for (const [y, rank] of [...'87654321'].entries()) {
    for (const [x, file] of [...'abcdefgh'].entries()) {
      centers.set(file + rank, { x: 24 + x * 48, y: 24 + y * 48 });
    }
  }
  assert.deepEqual(geometry(centers), g);
  centers.get('a7').x += 1;
  assert.throws(() => geometry(centers), /nonuniform/u);
});
test('requires every square to match, including identity on a capture', () => {
  const verify = calibrate(image(initialBoard), g);
  const first = nextBoard(initialBoard, 'e2e4');
  assert.equal(verify(image(initialBoard), first), false);
  assert.equal(verify(image(nextBoard(initialBoard, 'd2d4')), first), false);
  assert.equal(verify(image(first), first), true);
  assert.equal(verify(image(first.replace('P', 'R')), first), false);
  assert.equal(verify(image(first, true), first), true); // Outside sampled regions.
  assert.equal(verify(Buffer.alloc(g.width * g.height), first), false);
  const ambiguous = Buffer.alloc(g.width * g.height, 210);
  assert.throws(() => calibrate(ambiguous, g), /distinct/u);
});
test('rejects pre-dispatch frames, then accepts fresh board evidence without logging', async () => {
  const first = nextBoard(initialBoard, 'e2e4');
  const verify = calibrate(image(initialBoard), g);
  const latest = new LatestBoardFrame();
  latest.set({ id: 3, luma: image(first) });
  const wait = latest.wait(3, (frame) => verify(frame, first));
  latest.set({ id: 4, luma: image(initialBoard) });
  await Promise.resolve();
  latest.set({ id: 5, luma: image(first) });
  const result = await wait;
  assert.equal(result.id, 5);
  assert.equal(result.inspected, 2);
  await assert.rejects(latest.wait(5, () => true, 10), /No matching fresh/u);
});

test('coalesces completed frames to the newest one with no verifier queue', async () => {
  const latest = new LatestBoardFrame();
  const probing = [];
  const wait = latest.wait(0, (_, frame) => {
    probing.push(frame.id);
    return frame.id === 3;
  });
  for (const id of [1, 2, 3]) latest.set({ id, luma: Buffer.alloc(1) });
  assert.equal((await wait).id, 3);
  assert.deepEqual(probing, [3]);
});

test('shadow focus resolves the globally selected display rather than display zero', () => {
  const dump = `FocusedDisplayId: 8
FocusedWindows:
  displayId=0, name='me.efcode.chessbench/.Main'
  displayId=8, name='com.example.other/.View'`;
  assert.deepEqual(dispatcherFocus(dump), {
    displayId: 8,
    component: 'com.example.other/com.example.other.View',
  });
  assert.equal(dispatcherFocus(dump.replace('FocusedDisplayId: 8', 'FocusedDisplayId: 7')), null);
  assert.equal(dispatcherFocus(dump.replace('FocusedDisplayId: 8', '')), null);
  assert.equal(dispatcherFocus(dump + "\n  displayId=8, name='com.example.other/.View'"), null);
  assert.equal(dispatcherFocus(dump.replace('com.example.other/.View', 'System dialog')), null);
  assert.equal(windowComponent('mCurrentFocus=Window{1a u0 com.example.other/.View}'),
    'com.example.other/com.example.other.View');
});

test('shadow samples distinguish stable disagreement, abstention, and focus transitions', async () => {
  const first = 'mCurrentFocus=Window{2b u0 me.efcode.chessbench/.Main}';
  const second = 'mCurrentFocus=Window{1a u0 com.example.other/.View}';
  const candidate = "FocusedDisplayId: 8\nFocusedWindows:\n  displayId=8, name='com.example.other/.View'";
  const replies = [first, candidate, first, candidate, second, 'FocusedWindows: <none>', second];
  const samples = await measureShadowFocus(async () => replies.shift(), 3);
  assert.deepEqual(samples.map((s) => [s.stableReference, s.eligible, s.agrees]),
    [[true, true, false], [false, true, null], [true, false, null]]);
  assert.equal(replies.length, 0);
});
