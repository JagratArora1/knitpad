import { screenReaderConfig } from '@guidepup/playwright';
import { defineConfig, devices } from '@playwright/test';
import { PRODUCTION_WEB_URL } from './production/urls.ts';

/**
 * The NVDA pass (PLAN M7, D67): NVDA itself, driven by Guidepup, reads the live site in a visible
 * Chromium window. Windows only; it takes over the keyboard and the speakers, so the machine must
 * be left alone while it runs. Run by hand with `npm run test:nvda` after `npx @guidepup/setup
 * install nvda` (see docs/A11Y.md).
 */
export default defineConfig({
  ...screenReaderConfig,
  testDir: './nvda',
  retries: 0,
  timeout: 10 * 60_000,
  reporter: [['list']],
  use: {
    ...devices['Desktop Chrome'],
    ...screenReaderConfig.use,
    baseURL: PRODUCTION_WEB_URL,
    viewport: { width: 1280, height: 800 },
  },
});
