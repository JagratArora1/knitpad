import { HocuspocusProvider, HocuspocusProviderWebsocket } from '@hocuspocus/provider';
import { parseDocName } from '@knitpad/shared';
import type * as Y from 'yjs';

/** The shared socket's state, for the header's status pill. */
export type SyncStatus = 'connecting' | 'connected' | 'disconnected';

/** A live view of the sync status (useSyncExternalStore-shaped). */
export interface SyncStatusSource {
  readonly subscribe: (listener: () => void) => () => void;
  readonly getSnapshot: () => SyncStatus;
}

export interface SyncClient {
  /** Starts syncing `doc` under `name`; returns a function that stops it. */
  readonly attach: (name: string, doc: Y.Doc) => () => void;
  readonly status: SyncStatusSource;
  readonly destroy: () => void;
}

/** Returns a connect token for a workspace (dev endpoint now, the session in M4). */
export type TokenGetter = (workspaceId: string) => Promise<string>;

/**
 * One WebSocket for the whole app (Hocuspocus multiplexes documents over it) and one provider per
 * open document, attached by the LocalStore after IndexedDB has loaded the doc (ARCHITECTURE,
 * Connect, authenticate, sync). The socket opens on the first attach.
 */
export function createSyncClient(options: { url: string; getToken: TokenGetter }): SyncClient {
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
      return () => provider.destroy();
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
