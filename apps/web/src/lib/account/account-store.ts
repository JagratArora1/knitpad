import type { Role } from '@knitpad/shared';
import {
  AccountApiError,
  parseSession,
  type AccountApi,
  type AccountUser,
  type SessionInfo,
  type ShareLinkInfo,
} from './account-api.ts';

/** What the app knows about the account on this device (M4). */
export interface AccountState {
  /** `unknown` until the server (or this device's cached copy) has answered. */
  readonly status: 'unknown' | 'signed-out' | 'signed-in';
  readonly user: AccountUser | null;
  /** The account's workspaces on the server, with its role in each; these are the ones that sync. */
  readonly workspaces: ReadonlyMap<string, Role>;
  /** Whether the server offers "Continue with Google". */
  readonly google: boolean;
  /** True when the last refresh couldn't reach the server: the state is this device's last copy. */
  readonly offline: boolean;
}

export interface AccountStore {
  readonly subscribe: (listener: () => void) => () => void;
  readonly getSnapshot: () => AccountState;
  /** Asks the server who is signed in. Offline, keeps the last known state. */
  readonly refresh: () => Promise<void>;
  readonly signUp: (input: { email: string; password: string; name: string }) => Promise<void>;
  readonly verifyEmail: (token: string) => Promise<void>;
  readonly signIn: (input: { email: string; password: string }) => Promise<void>;
  readonly requestPasswordReset: (email: string) => Promise<void>;
  readonly resetPassword: (token: string, password: string) => Promise<void>;
  /** Ends the session on the server, then here. Throws (and changes nothing) if offline. */
  readonly signOut: () => Promise<void>;
  /**
   * Deletes the account and the workspaces it owns on the server (D63), then signs out here.
   * Throws, and changes nothing here, if the server refuses or can't be reached.
   */
  readonly deleteAccount: (confirmEmail: string) => Promise<void>;
  /** "Publish this local workspace": the server records it with this account as owner. */
  readonly publishWorkspace: (workspaceId: string) => Promise<void>;
  readonly googleStartUrl: (next: string) => string;
  /** Share links of a workspace this account may share (D50). */
  readonly createShareLink: (
    workspaceId: string,
    input: { permission: 'view' | 'edit'; expiresInDays: 1 | 7 | 30 | null },
  ) => Promise<{ link: ShareLinkInfo; url: string }>;
  readonly listShareLinks: (workspaceId: string) => Promise<ShareLinkInfo[]>;
  readonly revokeShareLink: (workspaceId: string, shareId: string) => Promise<void>;
  /** A connect token for the sync socket, reused until a minute before it expires. */
  readonly connectToken: () => Promise<string>;
  readonly destroy: () => void;
}

/** Where this device keeps its last known session (no secrets: the cookie is HttpOnly). */
export const ACCOUNT_CACHE_KEY = 'knitpad:account';
const REFRESH_MARGIN_MS = 60_000;

const UNKNOWN: AccountState = {
  status: 'unknown',
  user: null,
  workspaces: new Map(),
  google: false,
  offline: false,
};

function stateFrom(session: SessionInfo, offline = false): AccountState {
  return {
    status: session.user === null ? 'signed-out' : 'signed-in',
    user: session.user,
    workspaces: new Map(session.workspaces.map((m) => [m.id, m.role])),
    google: session.providers.google,
    offline,
  };
}

function readCache(storage: Storage | null): SessionInfo | null {
  try {
    const raw = storage?.getItem(ACCOUNT_CACHE_KEY);
    if (raw === null || raw === undefined) return null;
    const session = parseSession(JSON.parse(raw));
    return session.user === null ? null : session;
  } catch {
    return null;
  }
}

function writeCache(storage: Storage | null, session: SessionInfo): void {
  try {
    if (session.user === null) storage?.removeItem(ACCOUNT_CACHE_KEY);
    else storage?.setItem(ACCOUNT_CACHE_KEY, JSON.stringify(session));
  } catch {
    // Storage full or blocked: the state lasts this session.
  }
}

/**
 * The account as a live source for React (`useSyncExternalStore`) and the sync client. It starts
 * from this device's cached copy, so a reload offline still knows which workspaces sync, then asks
 * the server, and again whenever the browser comes back online.
 */
export function createAccountStore(options: {
  api: AccountApi;
  storage?: Storage | null;
  now?: () => number;
}): AccountStore {
  const { api } = options;
  const storage = options.storage === undefined ? safeLocalStorage() : options.storage;
  const now = options.now ?? Date.now;
  const listeners = new Set<() => void>();
  const cached = readCache(storage);
  let state: AccountState = cached === null ? UNKNOWN : stateFrom(cached, true);
  let token: { value: string; expiresAt: number; userId: string } | null = null;

  function set(next: AccountState): void {
    state = next;
    for (const listener of listeners) listener();
  }

  function apply(session: SessionInfo): void {
    writeCache(storage, session);
    if (session.user?.id !== token?.userId) token = null;
    set(stateFrom(session));
  }

  function signedOut(): void {
    apply({ user: null, workspaces: [], providers: { google: state.google } });
  }

  /** Never throws: when the server can't answer, the state says so (`offline`) and stays as it was. */
  async function refresh(): Promise<void> {
    try {
      apply(await api.session());
    } catch {
      if (!state.offline) set({ ...state, offline: true });
    }
  }

  /**
   * After signing in: the person is known at once (from the sign-in answer), then the server's view
   * of the account, workspaces included, follows.
   */
  async function afterSignIn(user: AccountUser): Promise<void> {
    token = null;
    set({ status: 'signed-in', user, workspaces: new Map(), google: state.google, offline: false });
    await refresh();
  }

  const onOnline = (): void => {
    void refresh();
  };
  globalThis.addEventListener('online', onOnline);

  return {
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot: () => state,
    refresh,
    signUp: (input) => api.signUp(input),
    verifyEmail: async (linkToken) => afterSignIn(await api.verifyEmail(linkToken)),
    signIn: async (input) => afterSignIn(await api.signIn(input)),
    requestPasswordReset: (email) => api.requestPasswordReset(email),
    resetPassword: async (linkToken, password) =>
      afterSignIn(await api.resetPassword(linkToken, password)),
    signOut: async () => {
      // Only the server can end the session (the cookie is HttpOnly), so a sign-out that can't
      // reach it fails and changes nothing here; otherwise the next refresh would sign back in.
      await api.signOut();
      token = null;
      signedOut();
    },
    deleteAccount: async (confirmEmail) => {
      await api.deleteAccount(confirmEmail);
      token = null;
      signedOut();
    },
    publishWorkspace: async (workspaceId) => {
      const membership = await api.publishWorkspace(workspaceId);
      const workspaces = new Map(state.workspaces).set(membership.id, membership.role);
      const session: SessionInfo = {
        user: state.user,
        workspaces: [...workspaces].map(([id, role]) => ({ id, role })),
        providers: { google: state.google },
      };
      writeCache(storage, session);
      set({ ...state, workspaces });
    },
    googleStartUrl: (next) => api.googleStartUrl(next),
    createShareLink: (workspaceId, input) => api.createShareLink(workspaceId, input),
    listShareLinks: (workspaceId) => api.listShareLinks(workspaceId),
    revokeShareLink: (workspaceId, shareId) => api.revokeShareLink(workspaceId, shareId),
    connectToken: async () => {
      const user = state.user;
      if (user === null) throw new AccountApiError(401, 'signed_out');
      if (
        token !== null &&
        token.userId === user.id &&
        token.expiresAt - REFRESH_MARGIN_MS > now()
      ) {
        return token.value;
      }
      try {
        const fresh = await api.connectToken();
        token = { value: fresh.token, expiresAt: fresh.expiresAt, userId: user.id };
        return fresh.token;
      } catch (error) {
        // The session ended on the server (signed out elsewhere, password reset): stop syncing.
        if (error instanceof AccountApiError && error.status === 401) signedOut();
        throw error;
      }
    },
    destroy: () => {
      globalThis.removeEventListener('online', onOnline);
      listeners.clear();
    },
  };
}

function safeLocalStorage(): Storage | null {
  try {
    return globalThis.localStorage;
  } catch {
    return null;
  }
}
