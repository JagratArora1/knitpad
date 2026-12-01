import { resolve } from 'node:path';
import { defineConfig, devices } from '@playwright/test';
import { SYNC_HTTP_URL, SYNC_PORT, WEB_URL } from './env.ts';

const repoRoot = resolve(import.meta.dirname, '..');
const isCI = Boolean(process.env.CI);

export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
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
        // A throwaway secret for the e2e run only (the server refuses to start without one, D32).
        JWT_SECRET: ['knitpad', 'e2e', 'only', 'not', 'a', 'real', 'secret'].join('-'),
      },
      reuseExistingServer: !isCI,
      timeout: 30_000,
    },
    {
      // Test the production build (service worker included), not the dev server.
      command: 'npm run build -w @knitpad/web && npm run preview -w @knitpad/web',
      cwd: repoRoot,
      url: WEB_URL,
      reuseExistingServer: !isCI,
      timeout: 180_000,
    },
  ],
});
