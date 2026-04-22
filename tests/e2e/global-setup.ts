import { spawn, ChildProcess } from 'node:child_process';
import { createConnection } from 'node:net';
import { resolve } from 'node:path';

// Keep in sync with playwright.config.ts.
const SIGNALING_PORT = 4444;

let child: ChildProcess | null = null;

// y-webrtc ships the signaling server under bin/server.js but does not expose
// it via the package exports map. Reach into node_modules directly instead.
const SERVER_PATH = resolve(process.cwd(), 'node_modules/y-webrtc/bin/server.js');

export default async function globalSetup() {
  child = spawn(process.execPath, [SERVER_PATH], {
    env: { ...process.env, PORT: String(SIGNALING_PORT) },
    stdio: 'pipe',
  });
  child.stdout?.on('data', (d) => process.stdout.write(`[signaling] ${d}`));
  child.stderr?.on('data', (d) => process.stderr.write(`[signaling] ${d}`));
  await waitForPort(SIGNALING_PORT, 5000);
  (globalThis as unknown as { __signalingChild: ChildProcess }).__signalingChild = child;
}

async function waitForPort(port: number, timeoutMs: number) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const ok = await new Promise<boolean>((resolve) => {
      const sock = createConnection({ host: '127.0.0.1', port });
      sock.once('connect', () => {
        sock.end();
        resolve(true);
      });
      sock.once('error', () => resolve(false));
    });
    if (ok) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`signaling server did not come up on port ${port} within ${timeoutMs}ms`);
}
