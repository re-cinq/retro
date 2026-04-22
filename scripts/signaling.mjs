#!/usr/bin/env node
// Standalone launcher for the y-webrtc signaling server.
// Playwright's globalSetup spawns its own; this script is for manual dev use.

import { spawn } from 'node:child_process';
import { resolve } from 'node:path';

const serverPath = resolve(process.cwd(), 'node_modules/y-webrtc/bin/server.js');
const port = process.env.PORT ?? '4444';

const child = spawn(process.execPath, [serverPath], {
  env: { ...process.env, PORT: port },
  stdio: 'inherit',
});

child.on('exit', (code) => process.exit(code ?? 0));
