import { defineConfig, devices } from '@playwright/test';
import { PRODUCTION_WEB_URL } from './production/urls.ts';

/**
 * The production smoke (PLAN M8, D64): runs `production/` against the deployed site and sync
 * server, starting nothing locally. One worker, no retries: it measures and must not hide a flake.
 * Run with `npm run test:production` (see the spec for the bench account it needs).
 */
export default defineConfig({
  testDir: './production',
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: PRODUCTION_WEB_URL,
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
