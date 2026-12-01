import { createId } from '@knitpad/shared';
import type { TokenGetter } from './sync-client.ts';

/** Where this browser keeps its stable development user id (until accounts, M4). */
export const LOCAL_USER_KEY = 'knitpad:user-id';

/** Refresh a token this long before it expires. */
const REFRESH_MARGIN_MS = 60_000;

export function localUserId(storage: Storage | null = safeLocalStorage()): string {
  try {
    const saved = storage?.getItem(LOCAL_USER_KEY);
    if (saved) return saved;
    const id = `dev-${createId()}`;
    storage?.setItem(LOCAL_USER_KEY, id);
    return id;
  } catch {
    return `dev-${createId()}`;
  }
}

/** The sync server's HTTP origin for its WebSocket URL (ws → http, wss → https). */
export function httpUrlFor(websocketUrl: string): string {
  const url = new URL(websocketUrl);
  url.protocol = url.protocol === 'wss:' ? 'https:' : 'http:';
  url.pathname = '';
  return url.toString().replace(/\/$/, '');
}

function expiryOf(token: string): number {
  const payload = token.split('.')[1];
  if (payload === undefined) return 0;
  const json = JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/'))) as { exp?: number };
  return typeof json.exp === 'number' ? json.exp * 1000 : 0;
}

/**
 * Fetches connect tokens from the sync server's development endpoint (`POST /dev/token`, D33),
 * one per workspace, reused until a minute before they expire. M4 replaces it with `/auth/token`.
 */
export function devTokenGetter(options: {
  syncUrl: string;
  userId: string;
  fetchImpl?: typeof fetch;
  now?: () => number;
}): TokenGetter {
  const fetchImpl = options.fetchImpl ?? fetch;
  const now = options.now ?? Date.now;
  const endpoint = `${httpUrlFor(options.syncUrl)}/dev/token`;
  const cache = new Map<string, { token: string; expiresAt: number }>();

  return async (workspaceId) => {
    const cached = cache.get(workspaceId);
    if (cached !== undefined && cached.expiresAt - REFRESH_MARGIN_MS > now()) return cached.token;
    const response = await fetchImpl(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ workspaceId, userId: options.userId }),
    });
    if (!response.ok)
      throw new Error(`the sync server refused a token (${String(response.status)})`);
    const { token } = (await response.json()) as { token: string };
    cache.set(workspaceId, { token, expiresAt: expiryOf(token) });
    return token;
  };
}

function safeLocalStorage(): Storage | null {
  try {
    return globalThis.localStorage;
  } catch {
    return null;
  }
}
