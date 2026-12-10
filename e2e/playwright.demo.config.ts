import { defineConfig, devices } from '@playwright/test';
import { PRODUCTION_WEB_URL } from './production/urls.ts';

/**
 * Records the demo video from the live site (`demo/demo.spec.ts`, D65). Not part of any check:
 * run it by hand with `npm run demo:record`.
 */
export default defineConfig({
  testDir: './demo',
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: { baseURL: PRODUCTION_WEB_URL },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
