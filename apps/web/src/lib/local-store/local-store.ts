import { IndexeddbPersistence } from 'y-indexeddb';
import * as Y from 'yjs';

/**
 * Where a doc's updates are stored on this device. The default is IndexedDB through y-indexeddb
 * (one database per doc name); tests and the in-memory fallback (M1) supply their own.
 */
export interface Persistence {
  /** Resolves once every stored update has been applied to the doc; rejects if storage can't open. */
  readonly whenSynced: Promise<unknown>;
  /** Stops persisting and closes the storage. Stored data is kept. */
  destroy(): Promise<void> | void;
}

export type PersistenceFactory = (name: string, doc: Y.Doc) => Persistence;

export const indexeddbPersistence: PersistenceFactory = (name, doc) =>
  new IndexeddbPersistence(name, doc);

/** One caller's view of an open doc. */
export interface DocHandle {
  readonly doc: Y.Doc;
  /** Resolves once the stored state is loaded into `doc` (the same promise for every handle). */
  readonly whenSynced: Promise<void>;
  /**
   * Releases this handle. When the last handle of a doc is released, the doc and its storage are
   * closed; the returned promise resolves once they are. Calling it again does nothing.
   */
  destroy(): Promise<void>;
}

export interface LocalStore {
  /**
   * Opens a doc by name. Every open of the same name shares one Y.Doc and one storage connection
   * until all of its handles are destroyed.
   */
  openDoc(name: string): DocHandle;
  /** Names of the docs currently open, for diagnostics and tests. */
  openNames(): string[];
}

interface Entry {
  readonly doc: Y.Doc;
  readonly persistence: Persistence;
  readonly whenSynced: Promise<void>;
  refs: number;
}

export function createLocalStore(
  createPersistence: PersistenceFactory = indexeddbPersistence,
): LocalStore {
  const entries = new Map<string, Entry>();

  function acquire(name: string): Entry {
    const existing = entries.get(name);
    if (existing !== undefined) {
      existing.refs += 1;
      return existing;
    }
    const doc = new Y.Doc();
    const persistence = createPersistence(name, doc);
    const whenSynced = persistence.whenSynced.then(() => undefined);
    // Callers observe the rejection through `whenSynced`; this keeps an unobserved one from being
    // reported as unhandled while the first caller is still mounting.
    whenSynced.catch(() => undefined);
    const entry: Entry = { doc, persistence, whenSynced, refs: 1 };
    entries.set(name, entry);
    return entry;
  }

  async function release(name: string, entry: Entry): Promise<void> {
    entry.refs -= 1;
    if (entry.refs > 0) return;
    if (entries.get(name) === entry) entries.delete(name);
    try {
      await entry.persistence.destroy();
    } finally {
      entry.doc.destroy();
    }
  }

  return {
    openDoc(name) {
      const entry = acquire(name);
      let released: Promise<void> | undefined;
      return {
        doc: entry.doc,
        whenSynced: entry.whenSynced,
        destroy() {
          released ??= release(name, entry);
          return released;
        },
      };
    },
    openNames() {
      return [...entries.keys()];
    },
  };
}
