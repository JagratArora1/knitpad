import { resolve } from 'node:path';
import { defineConfig, devices } from '@playwright/test';
import {
  E2E_JWT_SECRET,
  SYNC_BROWSER_WS_URL,
  SYNC_HTTP_URL,
  SYNC_PORT,
  SYNC_PUBLIC_URL,
  WEB_URL,
} from './env.ts';

const repoRoot = resolve(import.meta.dirname, '..');
const isCI = Boolean(process.env.CI);

export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  // Locally, the default (half the cores: 4 on Jagrat's PC) starved the browsers: 3 of 16 specs
  // timed out and the run took 4.0 min, against 16 of 16 in 2.6 min with 2 workers (D51).
  // CI keeps Playwright's default for its runner.
  workers: isCI ? undefined : 2,
  forbidOnly: isCI,
  retries: isCI ? 1 : 0,
  reporter: isCI ? [['github'], ['html', { open: 'never' }]] : [['list']],
  use: {
    baseURL: WEB_URL,
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    {
      command: 'npm run start -w @knitpad/sync',
      cwd: repoRoot,
      url: `${SYNC_HTTP_URL}/health`,
      env: {
        SYNC_HOST: '127.0.0.1',
        SYNC_PORT: String(SYNC_PORT),
        LOG_LEVEL: 'warn',
        JWT_SECRET: E2E_JWT_SECRET,
        // Specs about sync use grant tokens from /dev/token (D33, D48); the accounts spec signs up.
        DEV_AUTH: 'true',
        ALLOWED_ORIGINS: WEB_URL,
        SQLITE_PATH: ':memory:',
        // Accounts (M4): emails stay in the server's outbox (GET /dev/outbox), and their links
        // point at the build under test.
        MAIL_TRANSPORT: 'outbox',
        APP_URL: WEB_URL,
        SYNC_PUBLIC_URL,
      },
      reuseExistingServer: !isCI,
      timeout: 30_000,
    },
    {
      // Test the production build (service worker included), not the dev server.
      command: 'npm run build -w @knitpad/web && npm run preview -w @knitpad/web',
      cwd: repoRoot,
      url: WEB_URL,
      // The build syncs through the e2e sync server, so collaboration specs run end to end.
      env: { VITE_SYNC_URL: SYNC_BROWSER_WS_URL, KNITPAD_TEST_HOOK: '1' },
      reuseExistingServer: !isCI,
      timeout: 180_000,
    },
  ],
});
