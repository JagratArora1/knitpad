import { HocuspocusProvider, HocuspocusProviderWebsocket } from '@hocuspocus/provider';
import { ACCESS_ENDED_REASON, parseDocName, SHARE_REVOKED_REASON } from '@knitpad/shared';
import type { Awareness } from 'y-protocols/awareness';
import type * as Y from 'yjs';
import type { SyncAccess } from './sync-access.ts';

/** The shared socket's state. */
export type SyncStatus = 'connecting' | 'connected' | 'disconnected';

/** What the header's status pill shows (M3). */
export interface SyncState {
  readonly connection: SyncStatus;
  /**
   * Open docs that are syncing (M4). Zero when every open doc is local-only (signed out, or a
   * workspace that isn't published), so the pill describes this device instead of the socket.
   */
  readonly docs: number;
  /**
   * Local changes the server hasn't acknowledged, summed over the open docs: each provider's count
   * since it attached (Hocuspocus 4.x `unsyncedChanges`, D39). Edits stored before this page loaded
   * aren't counted, so 0 while disconnected doesn't mean everything is synced.
   */
  readonly unsynced: number;
}

/** A live view of the sync state (useSyncExternalStore-shaped; the snapshot is stable until it changes). */
export interface SyncStatusSource {
  readonly subscribe: (listener: () => void) => () => void;
  readonly getSnapshot: () => SyncState;
}

/** The parts of a Hocuspocus provider the client uses; tests pass a fake through `createProvider`. */
export interface ProviderLike {
  readonly attach: () => void;
  readonly destroy: () => void;
  readonly setAwarenessField: (key: string, value: unknown) => void;
  readonly awareness: Awareness | null;
  readonly unsyncedChanges: number;
  /** Sends a stateless message on this doc's connection (M5, D54). */
  readonly sendStateless: (payload: string) => void;
}

/** What the client gives each new provider. */
export interface ProviderOptions {
  name: string;
  document: Y.Doc;
  token: () => Promise<string>;
  /** Called whenever the provider's unsynced-change count changes. */
  onUnsyncedChanges: () => void;
  /**
   * The server refused the connection, or closed it because its share link was revoked (D50) or
   * its workspace was deleted (D63).
   */
  onDenied: () => void;
  /** A stateless message from the server for this doc (M5, D54). */
  onStateless: (payload: string) => void;
}

/** Each open doc's awareness (presence), once it is syncing; notifies when docs attach or detach. */
export interface AwarenessSource {
  readonly subscribe: (listener: () => void) => () => void;
  readonly get: (name: string) => Awareness | null;
}

/** Stateless messages on each doc's own connection (M5, D54: version history). */
export interface MessageChannel {
  /** Whether `name` is syncing now (its workspace syncs); changes are announced like awareness's. */
  readonly isSyncing: (name: string) => boolean;
  /** Sends `payload` about `name`; false if it isn't syncing or the socket isn't connected. */
  readonly send: (name: string, payload: string) => boolean;
  /** Messages the server sends about `name`, across reconnects. */
  readonly subscribe: (name: string, listener: (payload: string) => void) => () => void;
}

export interface SyncClient {
  /** Starts syncing `doc` under `name`; returns a function that stops it. */
  readonly attach: (name: string, doc: Y.Doc) => () => void;
  readonly status: SyncStatusSource;
  readonly awareness: AwarenessSource;
  readonly messages: MessageChannel;
  readonly destroy: () => void;
}

/** Returns a connect token for a workspace (the account's, or a dev grant in e2e builds). */
export type TokenGetter = (workspaceId: string) => Promise<string>;

/**
 * One WebSocket for the whole app (Hocuspocus multiplexes documents over it) and one provider per
 * open document that may sync, attached by the LocalStore after IndexedDB has loaded the doc
 * (ARCHITECTURE, Connect, authenticate, sync). Which docs sync follows `access` (M4, D48): when it
 * changes (sign-in, publish, sign-out), providers start or stop and presence updates, without a
 * reload. The socket opens with the first provider.
 */
export function createSyncClient(options: {
  url: string;
  /** Which workspaces sync, with which token and presence identity. */
  access: SyncAccess;
  /** Builds a provider on the shared socket (default: a real HocuspocusProvider). */
  createProvider?: (
    socket: () => HocuspocusProviderWebsocket,
    options: ProviderOptions,
  ) => ProviderLike;
}): SyncClient {
  const createProvider = options.createProvider ?? hocuspocusProvider;
  const { access } = options;
  /** Every open doc the LocalStore attached, whether or not it syncs right now. */
  const open = new Map<string, { doc: Y.Doc; workspaceId: string }>();
  const providers = new Map<string, ProviderLike>();
  const awarenessListeners = new Set<() => void>();
  const messageListeners = new Map<string, Set<(payload: string) => void>>();
  const awarenessChanged = (): void => {
    for (const listener of awarenessListeners) listener();
  };
  let socket: HocuspocusProviderWebsocket | null = null;
  let state: SyncState = { connection: 'disconnected', docs: 0, unsynced: 0 };
  const listeners = new Set<() => void>();
  const setState = (next: SyncState): void => {
    if (
      next.connection === state.connection &&
      next.docs === state.docs &&
      next.unsynced === state.unsynced
    ) {
      return;
    }
    state = next;
    for (const listener of listeners) listener();
  };
  const setStatus = (connection: SyncStatus): void => setState({ ...state, connection });
  const recount = (): void => {
    let unsynced = 0;
    for (const provider of providers.values()) unsynced += provider.unsyncedChanges;
    setState({ ...state, docs: providers.size, unsynced });
  };

  function sharedSocket(): HocuspocusProviderWebsocket {
    if (socket === null) {
      socket = new HocuspocusProviderWebsocket({
        url: options.url,
        onStatus: ({ status: next }) => setStatus(next),
      });
    }
    return socket;
  }

  let identity = access.identity();

  function start(name: string, doc: Y.Doc, workspaceId: string): void {
    const provider = createProvider(sharedSocket, {
      name,
      document: doc,
      token: () => access.getToken(workspaceId),
      onUnsyncedChanges: recount,
      onDenied: () => access.denied?.(workspaceId),
      onStateless: (payload) => {
        for (const listener of messageListeners.get(name) ?? []) listener(payload);
      },
    });
    providers.set(name, provider);
    provider.attach();
    provider.setAwarenessField('user', identity);
  }

  function stop(name: string): void {
    const provider = providers.get(name);
    if (provider === undefined) return;
    providers.delete(name);
    provider.destroy();
  }

  /** Brings providers and presence in line with `access`. */
  function reconcile(): void {
    let changed = false;
    for (const [name, entry] of open) {
      const want = access.canSync(entry.workspaceId);
      if (want && !providers.has(name)) {
        start(name, entry.doc, entry.workspaceId);
        changed = true;
      } else if (!want && providers.has(name)) {
        stop(name);
        changed = true;
      }
    }
    const next = access.identity();
    if (next !== identity) {
      identity = next;
      for (const provider of providers.values()) provider.setAwarenessField('user', identity);
    }
    if (changed) awarenessChanged();
    recount();
  }
  const unsubscribe = access.subscribe(reconcile);

  // Back online: connect now instead of waiting out the provider's backoff, which grows to 30 s
  // while the network is down (D45). `connect()` cancels the pending retry and tries at once.
  const reconnectNow = (): void => {
    if (socket !== null && state.connection !== 'connected') void socket.connect();
  };
  globalThis.addEventListener('online', reconnectNow);

  return {
    attach: (name, doc) => {
      const parsed = parseDocName(name);
      if (parsed === null) throw new Error(`not a syncable doc name: ${JSON.stringify(name)}`);
      const entry = { doc, workspaceId: parsed.workspaceId };
      open.set(name, entry);
      reconcile();
      return () => {
        if (open.get(name) !== entry) return;
        open.delete(name);
        if (providers.has(name)) {
          stop(name);
          awarenessChanged();
        }
        recount();
      };
    },
    awareness: {
      subscribe: (listener) => {
        awarenessListeners.add(listener);
        return () => awarenessListeners.delete(listener);
      },
      get: (name) => providers.get(name)?.awareness ?? null,
    },
    status: {
      subscribe: (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      getSnapshot: () => state,
    },
    messages: {
      isSyncing: (name) => providers.has(name),
      send: (name, payload) => {
        const provider = providers.get(name);
        if (provider === undefined || state.connection !== 'connected') return false;
        provider.sendStateless(payload);
        return true;
      },
      subscribe: (name, listener) => {
        let set = messageListeners.get(name);
        if (set === undefined) {
          set = new Set();
          messageListeners.set(name, set);
        }
        set.add(listener);
        return () => {
          set.delete(listener);
          if (set.size === 0) messageListeners.delete(name);
        };
      },
    },
    destroy: () => {
      unsubscribe();
      globalThis.removeEventListener('online', reconnectNow);
      for (const name of [...providers.keys()]) stop(name);
      open.clear();
      socket?.destroy();
      socket = null;
      setState({ connection: 'disconnected', docs: 0, unsynced: 0 });
    },
  };
}

function hocuspocusProvider(
  socket: () => HocuspocusProviderWebsocket,
  options: ProviderOptions,
): ProviderLike {
  return new HocuspocusProvider({
    websocketProvider: socket(),
    name: options.name,
    document: options.document,
    token: options.token,
    onUnsyncedChanges: options.onUnsyncedChanges,
    onAuthenticationFailed: () => options.onDenied(),
    onClose: ({ event }) => {
      // A revoked link (D50), or a workspace deleted with its owner's account (D63).
      if (event.reason === SHARE_REVOKED_REASON || event.reason === ACCESS_ENDED_REASON) {
        options.onDenied();
      }
    },
    onStateless: ({ payload }) => options.onStateless(payload),
  });
}
