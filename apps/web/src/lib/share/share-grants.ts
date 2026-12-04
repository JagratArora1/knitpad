import { isRole, isValidId, type Role } from '@knitpad/shared';
import { AccountApiError, type AccountApi } from '../account/account-api.ts';

/**
 * Workspaces opened through share links on this device (M4, D50). Each grant remembers its link, so
 * the app can trade it for a fresh 15-minute connect token whenever the sync socket needs one; the
 * server checks the link on every connect, and a revoked or expired link is forgotten here.
 */
/** What this device holds through share links. */
export interface ShareSnapshot {
  /** Workspace id → the role its working link grants. */
  readonly live: ReadonlyMap<string, Role>;
  /**
   * Workspaces whose link stopped working (revoked or expired). This device keeps what it last had,
   * shown read-only with a notice, and it no longer syncs (D50).
   */
  readonly ended: ReadonlySet<string>;
}

export interface ShareGrants {
  readonly subscribe: (listener: () => void) => () => void;
  readonly getSnapshot: () => ShareSnapshot;
  /** Opens a link: remembers it for its workspace and returns that workspace. */
  readonly redeem: (link: string) => Promise<{ workspaceId: string; role: Role }>;
  readonly connectToken: (workspaceId: string) => Promise<string>;
  /** The server refused or closed this workspace's grant: end it unless its link still works. */
  readonly recheck: (workspaceId: string) => Promise<void>;
  /** Drops everything this device holds for the workspace's link. */
  readonly forget: (workspaceId: string) => void;
  readonly destroy: () => void;
}

/** Where this device keeps its grants. The links are bearer secrets; clearing the device drops them. */
export const SHARES_KEY = 'knitpad:shares';
const REFRESH_MARGIN_MS = 60_000;

interface StoredGrant {
  workspaceId: string;
  role: Role;
  /** The link; empty once it stopped working. */
  link: string;
  ended?: boolean;
}

function readStored(storage: Storage | null): StoredGrant[] {
  try {
    const raw: unknown = JSON.parse(storage?.getItem(SHARES_KEY) ?? '[]');
    if (!Array.isArray(raw)) return [];
    return raw.filter(
      (item): item is StoredGrant =>
        typeof item === 'object' &&
        item !== null &&
        typeof (item as StoredGrant).workspaceId === 'string' &&
        isValidId((item as StoredGrant).workspaceId) &&
        typeof (item as StoredGrant).role === 'string' &&
        isRole((item as StoredGrant).role) &&
        typeof (item as StoredGrant).link === 'string' &&
        ((item as StoredGrant).ended === undefined ||
          typeof (item as StoredGrant).ended === 'boolean'),
    );
  } catch {
    return [];
  }
}

function isDeadLink(error: unknown): boolean {
  return error instanceof AccountApiError && error.code === 'invalid_link';
}

export function createShareGrants(options: {
  api: Pick<AccountApi, 'redeemShareLink'>;
  storage?: Storage | null;
  now?: () => number;
}): ShareGrants {
  const { api } = options;
  const storage = options.storage === undefined ? safeLocalStorage() : options.storage;
  const now = options.now ?? Date.now;
  const grants = new Map<string, StoredGrant>(readStored(storage).map((g) => [g.workspaceId, g]));
  const tokens = new Map<string, { value: string; expiresAt: number }>();
  const listeners = new Set<() => void>();
  const view = (): ShareSnapshot => ({
    live: new Map(
      [...grants.values()].filter((g) => g.ended !== true).map((g) => [g.workspaceId, g.role]),
    ),
    ended: new Set([...grants.values()].filter((g) => g.ended === true).map((g) => g.workspaceId)),
  });
  let snapshot = view();

  function publish(): void {
    snapshot = view();
    try {
      storage?.setItem(SHARES_KEY, JSON.stringify([...grants.values()]));
    } catch {
      // Storage full or blocked: the grants last this session.
    }
    for (const listener of listeners) listener();
  }
  function forget(workspaceId: string): void {
    tokens.delete(workspaceId);
    if (grants.delete(workspaceId)) publish();
  }

  /** The link stopped working: keep the workspace marked as ended, without the dead link. */
  function end(workspaceId: string): void {
    tokens.delete(workspaceId);
    const grant = grants.get(workspaceId);
    if (grant === undefined || grant.ended === true) return;
    grants.set(workspaceId, { ...grant, link: '', ended: true });
    publish();
  }

  async function fetchToken(grant: StoredGrant): Promise<string> {
    try {
      const fresh = await api.redeemShareLink(grant.link);
      tokens.set(grant.workspaceId, { value: fresh.token, expiresAt: fresh.expiresAt });
      return fresh.token;
    } catch (error) {
      if (isDeadLink(error)) end(grant.workspaceId);
      throw error;
    }
  }

  return {
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot: () => snapshot,
    redeem: async (link) => {
      const granted = await api.redeemShareLink(link);
      grants.set(granted.workspaceId, {
        workspaceId: granted.workspaceId,
        role: granted.role,
        link,
      });
      tokens.set(granted.workspaceId, { value: granted.token, expiresAt: granted.expiresAt });
      publish();
      return { workspaceId: granted.workspaceId, role: granted.role };
    },
    connectToken: async (workspaceId) => {
      const grant = grants.get(workspaceId);
      if (grant === undefined || grant.ended === true) throw new AccountApiError(403, 'no_grant');
      const cached = tokens.get(workspaceId);
      if (cached !== undefined && cached.expiresAt - REFRESH_MARGIN_MS > now()) return cached.value;
      return fetchToken(grant);
    },
    recheck: async (workspaceId) => {
      const grant = grants.get(workspaceId);
      if (grant === undefined || grant.ended === true) return;
      tokens.delete(workspaceId);
      try {
        await fetchToken(grant);
      } catch {
        // A dead link is ended by fetchToken; offline, the grant waits for the next try.
      }
    },
    forget,
    destroy: () => listeners.clear(),
  };
}

function safeLocalStorage(): Storage | null {
  try {
    return globalThis.localStorage;
  } catch {
    return null;
  }
}
