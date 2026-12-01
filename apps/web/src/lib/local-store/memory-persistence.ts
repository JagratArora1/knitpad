import * as Y from 'yjs';
import type { PersistenceFactory } from './local-store.ts';

/**
 * Keeps each doc's updates in memory instead of IndexedDB. Used when IndexedDB can't open (private
 * browsing, quota) so the app still works for the session, and by tests. Pass the same `updates`
 * map to several factories to simulate a reload that keeps the data.
 */
export function memoryPersistence(
  updates: Map<string, Uint8Array[]> = new Map(),
): PersistenceFactory {
  return (name, doc) => {
    for (const update of updates.get(name) ?? []) Y.applyUpdate(doc, update, 'memory-persistence');
    const store = (update: Uint8Array, origin: unknown): void => {
      if (origin === 'memory-persistence') return;
      const list = updates.get(name) ?? [];
      list.push(update);
      updates.set(name, list);
    };
    doc.on('update', store);
    return {
      whenSynced: Promise.resolve(),
      origin: 'memory-persistence',
      destroy: () => {
        doc.off('update', store);
      },
    };
  };
}
