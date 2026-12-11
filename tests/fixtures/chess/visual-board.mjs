import assert from 'node:assert/strict';

export const initialBoard = 'rnbqkbnrpppppppp................................PPPPPPPPRNBQKBNR';
const labels = new Set(initialBoard);
const side = 19;
const sampleCount = side * side;
const ranks = '87654321';
const files = 'abcdefgh';

export function squareIndex(name) {
  assert.match(name, /^[a-h][1-8]$/u);
  return 8 * ranks.indexOf(name[1]) + files.indexOf(name[0]);
}

export function nextBoard(board, move) {
  assert.match(move, /^[a-h][1-8][a-h][1-8]$/u, 'fixture supports ordinary moves only');
  const from = squareIndex(move.slice(0, 2)), to = squareIndex(move.slice(2));
  const next = [...board];
  assert.notEqual(next[from], '.');
  assert.notEqual(from, to);
  next[to] = next[from];
  next[from] = '.';
  return next.join('');
}

export function geometry(points) {
  const first = points.get('a8');
  const pitch = points.get('b8').x - first.x;
  assert.ok(Number.isInteger(pitch) && pitch >= 24 && pitch <= 192);
  const x = first.x - Math.floor(pitch / 2), y = first.y - Math.floor(pitch / 2);
  assert.ok(x >= 0 && y >= 0);
  for (const [name, p] of points) {
    const i = squareIndex(name);
    assert.equal(p.x, first.x + i % 8 * pitch, 'nonuniform board x');
    assert.equal(p.y, first.y + Math.floor(i / 8) * pitch, 'nonuniform board y');
  }
  assert.equal(points.size, 64);
  return { x, y, width: 8 * pitch, height: 8 * pitch, pitch };
}

function masks(frame, g) {
  assert.equal(frame.length, g.width * g.height);
  const offsets = [];
  for (let i = 0; i < side; i++) offsets.push(Math.round(g.pitch * (0.13 + 0.74 * i / (side - 1))));
  const output = [];
  for (let i = 0; i < 64; i++) {
    const x = i % 8 * g.pitch, y = Math.floor(i / 8) * g.pitch;
    const bg = frame[(y + 3) * g.width + x + 3];
    if (bg < 120) return null; // A black frame, overlay or uncalibrated crop is not evidence.
    const mask = new Uint8Array(sampleCount);
    let k = 0;
    for (const dy of offsets) {
      const row = (y + dy) * g.width + x;
      for (const dx of offsets) mask[k++] = Number(frame[row + dx] < bg * 0.62);
    }
    output.push(mask);
  }
  return output;
}

function distance(a, b) {
  let n = 0;
  for (let i = 0; i < a.length; i++) n += a[i] ^ b[i];
  return n;
}

export function calibrate(frame, g) {
  const examples = masks(frame, g);
  assert.ok(examples, 'initial board not visible');
  const bank = new Map();
  for (const label of labels) {
    // Keep same-label exemplars from both checkerboard colors when available.
    bank.set(label, examples.filter((_, i) => initialBoard[i] === label).slice(0, label === '.' ? 1 : 4));
  }
  function matchingBoard(luma, expected) {
    if (expected.length !== 64 || [...expected].some((c) => !bank.has(c))) return false;
    const actual = masks(luma, g);
    if (!actual) return false;
    for (let i = 0; i < 64; i++) {
      const target = expected[i];
      const d = Math.min(...bank.get(target).map((candidate) => distance(actual[i], candidate)));
      if (d > 16) return false;
      // Reject any square whose nearest different class is within the ambiguity margin.
      for (const [label, candidates] of bank) {
        if (label !== target && candidates.some((c) => distance(actual[i], c) <= d + 4)) return false;
      }
    }
    return true;
  }
  assert.ok(matchingBoard(frame, initialBoard), 'initial glyphs not sufficiently distinct');
  return matchingBoard;
}
