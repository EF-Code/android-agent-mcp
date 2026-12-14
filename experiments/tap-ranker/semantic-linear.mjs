// Experimental scoring only. Input is offline, precomputed numeric features.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export function loadLinear(bytes) {
  if (bytes.length < 13 || bytes.toString('ascii',0,4) !== 'TPL1') throw Error('Invalid magic');
  const d=bytes.readUInt8(4), s=bytes.readFloatLE(5), b=bytes.readFloatLE(9);
  if (d!==46 || bytes.length!==13+d || !Number.isFinite(s) || s<=0 || !Number.isFinite(b)) {
    throw Error('Invalid checkpoint');
  }
  const w=Float32Array.from({length:d},(_,i)=>bytes.readInt8(13+i)*s);
  return vectors => vectors.map(x => {
    if (!Array.isArray(x) || x.length!==d || !x.every(v=>Number.isFinite(v)&&v>=0&&v<=1)) {
      throw Error('Invalid feature vector');
    }
    return w.reduce((p,v,i)=>p+v*x[i],b);
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [checkpoint, input]=process.argv.slice(2);
  if (!checkpoint || !input) throw Error('Usage: node semantic-linear.mjs weights.tpl features.jsonl');
  const evaluate=loadLinear(readFileSync(checkpoint));
  for (const line of readFileSync(input,'utf8').trimEnd().split('\n')) {
    process.stdout.write(JSON.stringify(evaluate(JSON.parse(line).x))+'\n');
  }
}
