import { defineConfig } from 'vitest/config';

// One `vitest run` at the root runs every package's own vitest.config.ts.
// Playwright end-to-end tests live in e2e/ and run separately (npm run test:e2e).
export default defineConfig({
  test: {
    projects: ['packages/*', 'apps/*'],
  },
});
