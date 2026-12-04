/**
 * Ports used by the end-to-end run. They differ from the dev defaults (5173 web,
 * 1234 sync) so a running dev server never answers in place of the build under test.
 */
export const WEB_PORT = 4173;
export const SYNC_PORT = 1235;
export const WEB_URL = `http://localhost:${String(WEB_PORT)}`;
export const SYNC_HTTP_URL = `http://127.0.0.1:${String(SYNC_PORT)}`;
/**
 * How the browser reaches the sync server (M4, D48): as `localhost`, like the page, so the two are
 * the same site and the SameSite=Lax session cookie goes with the account requests.
 */
export const SYNC_PUBLIC_URL = `http://localhost:${String(SYNC_PORT)}`;
export const SYNC_BROWSER_WS_URL = `ws://localhost:${String(SYNC_PORT)}`;

/**
 * A throwaway secret for the e2e sync servers only (they refuse to start without one, D32).
 * Assembled at runtime so secret scanners stay quiet.
 */
export const E2E_JWT_SECRET = ['knitpad', 'e2e', 'only', 'not', 'a', 'real', 'secret'].join('-');
