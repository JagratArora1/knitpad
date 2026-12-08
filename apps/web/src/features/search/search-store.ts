import type { ChunkKind } from './chunks.ts';

/**
 * The search index on this device (M6 box 3, D57): one IndexedDB database, used by the search
 * worker, with one record per note:
 *
 *   notes  docName -> IndexedNote     index `workspaceId`
 *
 * A note's vectors are one Float32Array (row i belongs to chunk i), so a workspace of 10k chunks
 * is about a hundred records, not ten thousand: IndexedDB's cost is per record (D57 measured it).
 * "Sign out and clear this device" deletes the database (clear-device.ts); the store's connection
 * closes itself when that happens.
 */
export const SEARCH_DATABASE = 'knitpad:search';

export interface StoredChunk {
  readonly kind: ChunkKind;
  readonly index: number;
  /** Hash of the model and the text: an unchanged text keeps its vector. */
  readonly hash: string;
  readonly text: string;
}

export interface IndexedNote {
  readonly docName: string;
  readonly workspaceId: string;
  /** Hash of the model and every chunk: equal keys mean nothing to re-index. */
  readonly stateKey: string;
  readonly chunks: readonly StoredChunk[];
  /** `chunks.length × dims` values; row i is chunk i's unit vector. */
  readonly vectors: Float32Array;
}

export interface SearchStore {
  note(docName: string): Promise<IndexedNote | null>;
  saveNote(note: IndexedNote): Promise<void>;
  forgetNote(docName: string): Promise<void>;
  /** Every indexed note of a workspace. */
  workspace(workspaceId: string): Promise<IndexedNote[]>;
  /** Names of a workspace's indexed notes. */
  workspaceNotes(workspaceId: string): Promise<string[]>;
}

const NOTES = 'notes';
const BY_WORKSPACE = 'workspaceId';

function done<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'));
  });
}

function finished(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error('IndexedDB write failed'));
    transaction.onabort = () => reject(transaction.error ?? new Error('IndexedDB write aborted'));
  });
}

function open(factory: IDBFactory): Promise<IDBDatabase> {
  const request = factory.open(SEARCH_DATABASE, 1);
  request.onupgradeneeded = () => {
    const notes = request.result.createObjectStore(NOTES, { keyPath: 'docName' });
    notes.createIndex(BY_WORKSPACE, 'workspaceId');
  };
  return done(request);
}

export function createSearchStore(factory: IDBFactory): SearchStore {
  let connection: Promise<IDBDatabase> | null = null;
  /**
   * One connection, opened on first use and kept. It closes itself when another tab upgrades or
   * deletes the database (clear-device.ts), so that never waits on it; the next use reopens.
   */
  function withDb<T>(fn: (db: IDBDatabase) => Promise<T>): Promise<T> {
    if (connection === null) {
      const opening = open(factory).then((db) => {
        const forget = (): void => {
          db.close();
          if (connection === opening) connection = null;
        };
        db.onversionchange = forget;
        db.onclose = forget;
        return db;
      });
      opening.catch(() => {
        if (connection === opening) connection = null;
      });
      connection = opening;
    }
    return connection.then(fn);
  }

  const read = (db: IDBDatabase) => db.transaction(NOTES).objectStore(NOTES);
  function write(db: IDBDatabase, fn: (store: IDBObjectStore) => void): Promise<void> {
    const transaction = db.transaction(NOTES, 'readwrite');
    fn(transaction.objectStore(NOTES));
    return finished(transaction);
  }

  return {
    note: (docName) =>
      withDb(async (db) => {
        const row = (await done(read(db).get(docName))) as IndexedNote | undefined;
        return row ?? null;
      }),
    saveNote: (note) => withDb((db) => write(db, (store) => store.put(note))),
    forgetNote: (docName) => withDb((db) => write(db, (store) => store.delete(docName))),
    workspace: (workspaceId) =>
      withDb(
        async (db) =>
          (await done(read(db).index(BY_WORKSPACE).getAll(workspaceId))) as IndexedNote[],
      ),
    workspaceNotes: (workspaceId) =>
      withDb(async (db) =>
        (await done(read(db).index(BY_WORKSPACE).getAllKeys(workspaceId))).map(String),
      ),
  };
}
