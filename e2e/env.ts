/**
 * Ports used by the end-to-end run. They differ from the dev defaults (5173 web,
 * 1234 sync) so a running dev server never answers in place of the build under test.
 */
export const WEB_PORT = 4173;
export const SYNC_PORT = 1235;
export const WEB_URL = `http://localhost:${String(WEB_PORT)}`;
export const SYNC_HTTP_URL = `http://127.0.0.1:${String(SYNC_PORT)}`;
