// Experimental offline scores only. No package install and no device calls.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export function loadRanker(bytes) {
  if (bytes.length < 14 || bytes.toString('ascii', 0, 4) !== 'TPR1') {
    throw new Error('Invalid tap ranker magic');
  }
  const d = bytes.readUInt8(4);
  const h = bytes.readUInt8(5);
  const s1 = bytes.readFloatLE(6);
  const s2 = bytes.readFloatLE(10);
  if (!d || !h || bytes.length !== 18 + d*h + 5*h ||
      ![s1,s2].every(s => Number.isFinite(s) && s > 0)) {
    throw new Error('Invalid tap ranker shape or scales');
  }
  let offset = 14;
  const w1 = Float32Array.from({length: d*h}, () => bytes.readInt8(offset++) * s1);
  const b1 = Float32Array.from({length: h}, () => {
    const v = bytes.readFloatLE(offset);
    offset += 4;
    return v;
  });
  const w2 = Float32Array.from({length: h}, () => bytes.readInt8(offset++) * s2);
  const b2 = bytes.readFloatLE(offset);
  if (![...b1,b2].every(Number.isFinite)) throw new Error('Invalid tap ranker bias');
  return function score(candidates) {
    if (!Array.isArray(candidates) || candidates.length < 2 || candidates.length > 160) {
      throw new Error('Expected 2–160 candidate vectors');
    }
    const hidden = new Float64Array(h);
    return candidates.map(x => {
      if (!Array.isArray(x) || x.length !== d || !x.every(v => Number.isFinite(v) && v >= 0 && v <= 1)) {
        throw new Error('Invalid candidate feature vector');
      }
      hidden.set(b1);
      for (let i=0; i<d; i++) {
        for (let j=0; j<h; j++) hidden[j] += x[i]*w1[i*h+j];
      }
      let value = b2;
      for (let j=0; j<h; j++) value += Math.max(0,hidden[j])*w2[j];
      return value;
    });
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [checkpoint, input] = process.argv.slice(2);
  if (!checkpoint || !input) throw new Error('Usage: node rank.mjs weights.tpr features.jsonl');
  const score = loadRanker(readFileSync(checkpoint));
  for (const line of readFileSync(input,'utf8').trimEnd().split('\n')) {
    process.stdout.write(JSON.stringify(score(JSON.parse(line).x))+'\n');
  }
}
