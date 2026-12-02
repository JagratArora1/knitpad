import { HocuspocusProvider, HocuspocusProviderWebsocket } from '@hocuspocus/provider';
import { parseDocName } from '@knitpad/shared';
import type { Awareness } from 'y-protocols/awareness';
import type * as Y from 'yjs';
import type { Identity } from './identity.ts';

/** The shared socket's state. */
export type SyncStatus = 'connecting' | 'connected' | 'disconnected';

/** What the header's status pill shows (M3). */
export interface SyncState {
  readonly connection: SyncStatus;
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
}

/** What the client gives each new provider. */
export interface ProviderOptions {
  name: string;
  document: Y.Doc;
  token: () => Promise<string>;
  /** Called whenever the provider's unsynced-change count changes. */
  onUnsyncedChanges: () => void;
}

/** Each open doc's awareness (presence), once it is syncing; notifies when docs attach or detach. */
export interface AwarenessSource {
  readonly subscribe: (listener: () => void) => () => void;
  readonly get: (name: string) => Awareness | null;
}

export interface SyncClient {
  /** Starts syncing `doc` under `name`; returns a function that stops it. */
  readonly attach: (name: string, doc: Y.Doc) => () => void;
  readonly status: SyncStatusSource;
  readonly awareness: AwarenessSource;
  readonly destroy: () => void;
}

/** Returns a connect token for a workspace (dev endpoint now, the session in M4). */
export type TokenGetter = (workspaceId: string) => Promise<string>;

/**
 * One WebSocket for the whole app (Hocuspocus multiplexes documents over it) and one provider per
 * open document, attached by the LocalStore after IndexedDB has loaded the doc (ARCHITECTURE,
 * Connect, authenticate, sync). The socket opens on the first attach.
 */
export function createSyncClient(options: {
  url: string;
  getToken: TokenGetter;
  /** Shown to other people in the doc (presence). */
  identity: Identity;
  /** Builds a provider on the shared socket (default: a real HocuspocusProvider). */
  createProvider?: (
    socket: () => HocuspocusProviderWebsocket,
    options: ProviderOptions,
  ) => ProviderLike;
}): SyncClient {
  const createProvider = options.createProvider ?? hocuspocusProvider;
  const providers = new Map<string, ProviderLike>();
  const awarenessListeners = new Set<() => void>();
  const awarenessChanged = (): void => {
    for (const listener of awarenessListeners) listener();
  };
  let socket: HocuspocusProviderWebsocket | null = null;
  let state: SyncState = { connection: 'disconnected', unsynced: 0 };
  const listeners = new Set<() => void>();
  const setState = (next: SyncState): void => {
    if (next.connection === state.connection && next.unsynced === state.unsynced) return;
    state = next;
    for (const listener of listeners) listener();
  };
  const setStatus = (connection: SyncStatus): void => setState({ ...state, connection });
  const recount = (): void => {
    let unsynced = 0;
    for (const provider of providers.values()) unsynced += provider.unsyncedChanges;
    setState({ ...state, unsynced });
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
      const provider = createProvider(sharedSocket, {
        name,
        document: doc,
        token: () => options.getToken(parsed.workspaceId),
        onUnsyncedChanges: recount,
      });
      providers.set(name, provider);
      provider.attach();
      provider.setAwarenessField('user', options.identity);
      awarenessChanged();
      recount();
      return () => {
        if (providers.get(name) === provider) providers.delete(name);
        provider.destroy();
        awarenessChanged();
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
    destroy: () => {
      globalThis.removeEventListener('online', reconnectNow);
      socket?.destroy();
      socket = null;
      setStatus('disconnected');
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
  });
}
