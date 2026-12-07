import react from '@vitejs/plugin-react';
import { defineProject } from 'vitest/config';

export default defineProject({
  plugins: [react()],
  test: {
    name: 'web',
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}'],
    setupFiles: ['./src/test/setup.ts'],
    // Local-only, whatever the root .env says: SETUP.md has developers set VITE_SYNC_URL there to
    // use accounts, and the app-shell tests expect no sync server (D52). Tests of sync pass
    // `syncUrl` to the router themselves.
    env: { VITE_SYNC_URL: '' },
  },
});
