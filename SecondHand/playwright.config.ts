import { defineConfig } from '@playwright/test';

const frontendUrl = 'http://127.0.0.1:3173';
const apiUrl = 'http://127.0.0.1:4173';

export default defineConfig({
  testDir: './e2e',
  globalTeardown: './e2e/global-teardown.ts',
  fullyParallel: false,
  workers: 1,
  timeout: 120_000,
  expect: { timeout: 8_000 },
  reporter: [['list']],
  use: {
    baseURL: frontendUrl,
    browserName: 'chromium',
    channel: 'msedge',
    headless: true,
    viewport: { width: 1440, height: 1000 },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: [
    {
      command: 'node server/test-support/browser-api.mjs',
      url: `${apiUrl}/api/v1/health/ready`,
      reuseExistingServer: false,
      timeout: 120_000,
      env: { GOSH_BROWSER_TEST: '1' },
    },
    {
      command: 'node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 3173 --strictPort',
      url: frontendUrl,
      reuseExistingServer: false,
      timeout: 60_000,
      env: { VITE_API_BASE_URL: `${apiUrl}/api/v1` },
    },
  ],
});
