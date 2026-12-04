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
  /** The transaction origin used when loading stored updates, so loading isn't taken for an edit. */
  readonly origin?: unknown;
}

export type PersistenceFactory = (name: string, doc: Y.Doc) => Persistence;

export const indexeddbPersistence: PersistenceFactory = (name, doc) => {
  const idb = new IndexeddbPersistence(name, doc);
  let openFailed = false;
  // y-indexeddb's own whenSynced waits for a 'synced' event that never comes when the database
  // can't open; chaining on its open promise turns that into a rejection the caller can act on.
  const whenSynced = idb._db.then(
    () => idb.whenSynced,
    (error: unknown) => {
      openFailed = true;
      throw error instanceof Error ? error : new Error(String(error));
    },
  );
  return {
    whenSynced,
    origin: idb,
    destroy: () =>
      idb.destroy().catch((error: unknown) => {
        // A database that never opened has nothing to close.
        if (!openFailed) throw error;
      }),
  };
};

/** One caller's view of an open doc. */
export interface DocHandle {
  readonly doc: Y.Doc;
  /** Resolves once the stored state is loaded into `doc` (the same promise for every handle). */
  readonly whenSynced: Promise<void>;
  /**
   * Releases this handle. When the last handle of a doc is released, the doc and its storage are
   * closed after `closeDelayMs`; the returned promise resolves once they are, or once the doc is
   * opened again in the meantime. Calling it again does nothing.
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
  /**
   * Closes every open doc and its storage now, whatever handles remain (M4: before this device's
   * data is deleted). Docs opened afterwards start afresh.
   */
  closeAll(): Promise<void>;
}

interface Entry {
  readonly doc: Y.Doc;
  readonly persistence: Persistence;
  readonly whenSynced: Promise<void>;
  refs: number;
  /** Set while the last handle is released but the doc is not closed yet (see `closeDelayMs`). */
  pendingClose?: { timer: ReturnType<typeof setTimeout>; done: () => void };
  /** Stops syncing this doc, once `attach` has started it. */
  detach?: () => void;
  closed?: boolean;
}

export interface LocalStoreOptions {
  /**
   * How long a doc with no handles stays open before it is closed. A doc opened again in that time
   * is reused, so React StrictMode's mount, unmount and mount (and a quick switch back to a note)
   * keeps one Y.Doc and one IndexedDB connection. Default 0: closed on the next macrotask.
   */
  readonly closeDelayMs?: number;
  /**
   * Starts syncing a doc once its stored state is loaded (M2); returns a function that stops it.
   * Called once per open doc, however many views share it. Absent: local-only.
   */
  readonly attach?: (name: string, doc: Y.Doc) => () => void;
}

export function createLocalStore(
  createPersistence: PersistenceFactory = indexeddbPersistence,
  options: LocalStoreOptions = {},
): LocalStore {
  const closeDelayMs = options.closeDelayMs ?? 0;
  const entries = new Map<string, Entry>();

  function acquire(name: string): Entry {
    const existing = entries.get(name);
    if (existing !== undefined) {
      existing.refs += 1;
      if (existing.pendingClose !== undefined) {
        clearTimeout(existing.pendingClose.timer);
        existing.pendingClose.done();
        delete existing.pendingClose;
      }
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
    const attach = options.attach;
    if (attach !== undefined) {
      // Sync starts after IndexedDB has loaded the doc, so the first exchange with the server only
      // sends what the server lacks (ARCHITECTURE, Connect, authenticate, sync).
      void whenSynced.then(
        () => {
          if (entry.closed !== true) entry.detach = attach(name, doc);
        },
        () => {
          // Storage failed to open: the durable persistence falls back first; nothing to sync here.
        },
      );
    }
    return entry;
  }

  async function close(name: string, entry: Entry): Promise<void> {
    if (entries.get(name) === entry) entries.delete(name);
    entry.closed = true;
    entry.detach?.();
    try {
      await entry.persistence.destroy();
    } finally {
      entry.doc.destroy();
    }
  }

  function release(name: string, entry: Entry): Promise<void> {
    entry.refs -= 1;
    if (entry.refs > 0) return Promise.resolve();
    return new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        delete entry.pendingClose;
        close(name, entry).then(resolve, reject);
      }, closeDelayMs);
      // Reopened before the timer fired: the doc stays open, and this release is complete.
      entry.pendingClose = { timer, done: resolve };
    });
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
    async closeAll() {
      const open = [...entries];
      for (const [, entry] of open) {
        if (entry.pendingClose !== undefined) {
          clearTimeout(entry.pendingClose.timer);
          entry.pendingClose.done();
          delete entry.pendingClose;
        }
      }
      await Promise.all(open.map(([name, entry]) => close(name, entry)));
    },
  };
}
