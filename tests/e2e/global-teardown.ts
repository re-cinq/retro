import type { ChildProcess } from 'node:child_process';

export default async function globalTeardown() {
  const child = (globalThis as unknown as { __signalingChild?: ChildProcess }).__signalingChild;
  if (child && !child.killed) {
    child.kill('SIGTERM');
  }
}
