/**
 * The deployment the production smoke checks (D64). Defaults to the live site; set
 * KNITPAD_WEB_URL and KNITPAD_SYNC_URL to check another one.
 */
export const PRODUCTION_WEB_URL =
  process.env['KNITPAD_WEB_URL'] ?? 'https://knitpad.jagratarora.com';
export const PRODUCTION_SYNC_URL =
  process.env['KNITPAD_SYNC_URL'] ?? 'https://knitpad-sync.jagratarora.com';
