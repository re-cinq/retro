import { defineConfig, devices } from '@playwright/test';

// Keep this in sync with tests/e2e/global-setup.ts — both need the port to
// match. Kept inline to avoid a cross-tsconfig shared module.
const SIGNALING_URL = 'ws://127.0.0.1:4444';

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: 1,
  reporter: process.env.CI ? 'github' : 'list',
  timeout: 30_000,
  expect: { timeout: 5_000 },
  use: {
    baseURL: 'http://127.0.0.1:5173',
    trace: 'on-first-retry',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
  ],
  globalSetup: './tests/e2e/global-setup.ts',
  globalTeardown: './tests/e2e/global-teardown.ts',
  webServer: {
    command: 'npm run dev',
    url: 'http://127.0.0.1:5173',
    // Never reuse an existing dev server. We inject test-only env
    // (VITE_SIGNALING_URL, VITE_CANARY_TIMEOUT_MS) that gets baked into the
    // vite bundle at startup — reusing a server from a prior run leaves that
    // env live after the paired signaling server is already torn down, which
    // silently breaks manual browsing until you restart vite.
    reuseExistingServer: false,
    timeout: 30_000,
    env: {
      VITE_SIGNALING_URL: SIGNALING_URL,
      // Speed up tests — 5s per fresh-board open is painful in aggregate.
      VITE_CANARY_TIMEOUT_MS: '500',
    },
  },
});

