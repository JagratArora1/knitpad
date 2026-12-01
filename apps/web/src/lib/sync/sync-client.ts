import { HocuspocusProvider, HocuspocusProviderWebsocket } from '@hocuspocus/provider';
import { parseDocName } from '@knitpad/shared';
import type { Awareness } from 'y-protocols/awareness';
import type * as Y from 'yjs';
import type { Identity } from './identity.ts';

/** The shared socket's state, for the header's status pill. */
export type SyncStatus = 'connecting' | 'connected' | 'disconnected';

/** A live view of the sync status (useSyncExternalStore-shaped). */
export interface SyncStatusSource {
  readonly subscribe: (listener: () => void) => () => void;
  readonly getSnapshot: () => SyncStatus;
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
}): SyncClient {
  const providers = new Map<string, HocuspocusProvider>();
  const awarenessListeners = new Set<() => void>();
  const awarenessChanged = (): void => {
    for (const listener of awarenessListeners) listener();
  };
  let socket: HocuspocusProviderWebsocket | null = null;
  let status: SyncStatus = 'disconnected';
  const listeners = new Set<() => void>();
  const setStatus = (next: SyncStatus): void => {
    if (next === status) return;
    status = next;
    for (const listener of listeners) listener();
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

  return {
    attach: (name, doc) => {
      const parsed = parseDocName(name);
      if (parsed === null) throw new Error(`not a syncable doc name: ${JSON.stringify(name)}`);
      const provider = new HocuspocusProvider({
        websocketProvider: sharedSocket(),
        name,
        document: doc,
        token: () => options.getToken(parsed.workspaceId),
      });
      provider.attach();
      provider.setAwarenessField('user', options.identity);
      providers.set(name, provider);
      awarenessChanged();
      return () => {
        if (providers.get(name) === provider) providers.delete(name);
        provider.destroy();
        awarenessChanged();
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
      getSnapshot: () => status,
    },
    destroy: () => {
      socket?.destroy();
      socket = null;
      setStatus('disconnected');
    },
  };
}
