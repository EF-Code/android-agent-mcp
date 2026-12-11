import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { AdbScrcpyClient, AdbScrcpyOptions4_1 } from '@yume-chan/adb-scrcpy';
import { AdbServerNodeJsClient } from '@yume-chan/adb-server-node-tcp';

const remote = '/data/local/tmp/chess-benchmark-visual.jar';
const exec = promisify(execFile);

export class LatestBoardFrame {
  frame;
  failure;
  listeners = new Set();
  pending = false;

  set(frame) {
    this.frame = frame;
    if (this.pending) return;
    this.pending = true;
    queueMicrotask(() => {
      this.pending = false;
      for (const notify of this.listeners) notify();
    });
  }

  fail(error) {
    this.failure = error;
    for (const notify of this.listeners) notify();
  }

  async wait(after, test, timeoutMs = 1500) {
    return new Promise((resolve, reject) => {
      let evaluated = after, inspected = 0;
      const timer = setTimeout(() => finish(new Error('No matching fresh board frame')), timeoutMs);
      const finish = (error, result) => {
        clearTimeout(timer);
        this.listeners.delete(probe);
        if (error) reject(error);
        else resolve(result);
      };
      const probe = () => {
        if (this.failure) return finish(this.failure);
        const frame = this.frame;
        if (!frame || frame.id <= evaluated) return;
        evaluated = frame.id;
        inspected++;
        try {
          if (test(frame.luma, frame)) finish(null, { ...frame, inspected, verifiedAt: performance.now() });
        } catch (error) {
          finish(error);
        }
      };
      this.listeners.add(probe);
      probe();
    });
  }
}

export async function startVisualStream(serial, g, deviceCrop = false) {
  assert.match(serial, /^emulator-\d+$/u);
  const server = process.env.ANDROID_AGENT_MCP_SCRCPY_SERVER_PATH;
  assert.ok(server, 'Pinned scrcpy server is required');
  await exec('adb', ['-s', serial, 'push', server, remote], { timeout: 30_000 });
  const adb = await new AdbServerNodeJsClient().createAdb({ serial });
  let client, reader, decoder;
  const latest = new LatestBoardFrame();
  let closed = false;
  const close = async () => {
    closed = true;
    decoder?.kill();
    await Promise.allSettled([reader?.cancel(), client?.close(), adb.close()]);
  };
  try {
    client = await AdbScrcpyClient.start(adb, remote, new AdbScrcpyOptions4_1({
      video: true, videoCodec: 'h264', audio: false, control: false, scid: '00014321',
      maxFps: 60, videoBitRate: 8_000_000, logLevel: 'error',
      crop: deviceCrop ? `${g.width}:${g.height}:${g.x}:${g.y}` : undefined,
    }));
    // Consume the server's bounded diagnostic output and the video socket independently.
    void (async () => {
      const log = client.output.getReader();
      try {
        while (!(await log.read()).done) { /* Discard server logs; report observer errors. */ }
      } finally {
        log.releaseLock();
      }
    })().catch((error) => { if (!closed) latest.fail(error); });
    const video = await client.videoStream;
    assert.ok(video);
    reader = video.stream.getReader();
    const dimensions = (await exec('adb', ['-s', serial, 'shell', 'wm', 'size'],
      { timeout: 5000 })).stdout.trim().split('\n').at(-1).match(/(\d+)x(\d+)/u);
    assert.ok(dimensions, 'Unable to read emulator display dimensions');
    const [width, height] = dimensions.slice(1).map(Number);
    decoder = spawn(process.env.CHESS_VISION_PYTHON ?? 'python3', [
      '-u', fileURLToPath(new URL('./decode-luma.py', import.meta.url)),
      ...[deviceCrop ? 0 : g.x, deviceCrop ? 0 : g.y, g.width, g.height].map(String),
    ], { stdio: ['pipe', 'pipe', 'inherit'] });
    decoder.on('error', (error) => latest.fail(error));
    decoder.stdin.on('error', (error) => { if (!closed) latest.fail(error); });
    decoder.on('exit', (code) => {
      if (!closed) latest.fail(new Error('H.264 decoder exited: ' + code));
    });
    const arrivals = new Map();
    const frameBytes = 8 + g.width * g.height;
    let frame = Buffer.allocUnsafe(frameBytes), offset = 0, id = 0;
    decoder.stdout.on('data', (chunk) => {
      let i = 0;
      while (i < chunk.length) {
        const n = Math.min(chunk.length - i, frameBytes - offset);
        chunk.copy(frame, offset, i, i + n);
        offset += n;
        i += n;
        if (offset !== frameBytes) continue;
        const pts = frame.readBigInt64BE(0);
        const packetAt = arrivals.get(pts);
        arrivals.delete(pts);
        if (packetAt !== undefined) {
          latest.set({
            id: ++id, pts, packetAt, decodedAt: performance.now(), luma: frame.subarray(8),
          });
        }
        frame = Buffer.allocUnsafe(frameBytes);
        offset = 0;
      }
    });
    const checkDimensions = (w, h) => {
      assert.equal(w, deviceCrop ? g.width : width, 'scrcpy changed horizontal scale');
      assert.equal(h, deviceCrop ? g.height : height, 'scrcpy changed vertical scale');
    };
    void (async () => {
      while (true) {
        const { done, value } = await reader.read();
        if (done) throw new Error('scrcpy video stream ended');
        if (value.type === 'session') {
          checkDimensions(value.width, value.height);
          continue;
        }
        if (video.width && video.height) checkDimensions(video.width, video.height);
        const pts = value.type === 'configuration' ? -1n : value.pts;
        if (pts === undefined) throw new Error('scrcpy packet timestamp missing');
        if (pts >= 0n) {
          arrivals.set(pts, performance.now());
          if (arrivals.size > 180) throw new Error('H.264 decoder is not keeping up');
        }
        const header = Buffer.alloc(12);
        header.writeUInt32BE(value.data.length, 0);
        header.writeBigInt64BE(pts, 4);
        if (!decoder.stdin.write(Buffer.concat([header, value.data]))) {
          await once(decoder.stdin, 'drain');
        }
      }
    })().catch((error) => { if (!closed) latest.fail(error); });
    return { latest, close };
  } catch (error) {
    await close();
    throw error;
  }
}
