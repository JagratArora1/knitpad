import { useMemo, useSyncExternalStore } from 'react';
import type * as Y from 'yjs';
import type { DocHandle, LocalStore } from './local-store.ts';
import { useLocalStore } from './local-store-context.ts';

/** What a component sees of a doc: loading until the stored state is applied, then ready. */
export type YDocState =
  | { status: 'loading'; doc: Y.Doc | null; error: null }
  | { status: 'ready'; doc: Y.Doc; error: null }
  | { status: 'error'; doc: Y.Doc; error: Error };

const INITIAL: YDocState = { status: 'loading', doc: null, error: null };

/**
 * One component's subscription to one doc. Opening happens in `subscribe` (after commit), never
 * during render; closing happens when React unsubscribes. React StrictMode subscribes, unsubscribes
 * and subscribes again: the store's close delay makes the second open reuse the first doc.
 */
function createDocSubscription(store: LocalStore, name: string) {
  let snapshot: YDocState = INITIAL;
  let handle: DocHandle | null = null;
  const listeners = new Set<() => void>();
  const set = (next: YDocState): void => {
    snapshot = next;
    for (const listener of listeners) listener();
  };

  return {
    getSnapshot: (): YDocState => snapshot,
    subscribe: (listener: () => void): (() => void) => {
      listeners.add(listener);
      if (handle === null) {
        const current = store.openDoc(name);
        handle = current;
        if (snapshot.doc !== current.doc) set({ status: 'loading', doc: current.doc, error: null });
        current.whenSynced.then(
          () => {
            if (handle === current) set({ status: 'ready', doc: current.doc, error: null });
          },
          (error: unknown) => {
            if (handle !== current) return;
            const cause = error instanceof Error ? error : new Error(String(error));
            set({ status: 'error', doc: current.doc, error: cause });
          },
        );
      }
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0 && handle !== null) {
          const released = handle;
          handle = null;
          void released.destroy();
        }
      };
    },
  };
}

/**
 * Opens the doc called `name` for as long as the component is mounted. The returned state starts
 * as `loading` (with `doc` set once it is open), becomes `ready` when the stored state is applied,
 * or `error` if storage could not open. Components never touch IndexedDB themselves.
 */
export function useYDoc(name: string): YDocState {
  const store = useLocalStore();
  const subscription = useMemo(() => createDocSubscription(store, name), [store, name]);
  return useSyncExternalStore(subscription.subscribe, subscription.getSnapshot);
}
