import {
  autoVersionsToPrune,
  createId,
  MAX_NAMED_VERSIONS,
  needsAutoVersion,
  normaliseVersionLabel,
  type VersionInfo,
  type VersionKind,
  type VersionRecord,
} from '@knitpad/shared';
import { VersionRequestError, type VersionSource } from './version-source.ts';

/**
 * Versions of local-only documents (M5, D54), in one IndexedDB database for the whole app, with the
 * same rules as the server's: automatic versions when due, named ones on request, the same
 * retention. "Sign out and clear this device" deletes the database (clear-device.ts).
 */
export const VERSIONS_DATABASE = 'knitpad:versions';
const STORE = 'versions';

interface StoredVersion extends VersionRecord {
  docName: string;
  state: Uint8Array;
}

/** A local source can also save automatic versions; the server saves those itself. */
export interface LocalVersionSource extends VersionSource {
  /** Saves an automatic version if one is due; `idle` when the document is being left. */
  recordAuto(idle: boolean): Promise<boolean>;
}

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

function openDatabase(factory: IDBFactory): Promise<IDBDatabase> {
  const request = factory.open(VERSIONS_DATABASE, 1);
  request.onupgradeneeded = () => {
    const store = request.result.createObjectStore(STORE, { keyPath: ['docName', 'id'] });
    store.createIndex('docName', 'docName');
  };
  return done(request);
}

/** Opens the database for one operation and closes it after, so clearing the device never waits. */
async function withDatabase<T>(
  factory: IDBFactory,
  fn: (db: IDBDatabase) => Promise<T>,
): Promise<T> {
  const db = await openDatabase(factory);
  try {
    return await fn(db);
  } finally {
    db.close();
  }
}

async function sha256(state: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', state as Uint8Array<ArrayBuffer>);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function info({ id, kind, label, createdAt }: VersionRecord): VersionInfo {
  return { id, kind, label, createdAt };
}

/** This browser's IndexedDB, or null where there is none (some private modes, tests). */
export function availableIndexedDB(): IDBFactory | null {
  return 'indexedDB' in globalThis ? globalThis.indexedDB : null;
}

/** Listeners per document, shared by every source for it in this tab. */
const listeners = new Map<string, Set<() => void>>();

function notify(name: string): void {
  for (const listener of listeners.get(name) ?? []) listener();
}

export function localVersionSource(
  name: string,
  options: { state: () => Uint8Array; indexedDB?: IDBFactory; now?: () => number },
): LocalVersionSource {
  // Resolved per call, so a browser without IndexedDB fails each request instead of the caller.
  const factory = (): IDBFactory => {
    const found = options.indexedDB ?? availableIndexedDB();
    if (found === null) throw new VersionRequestError('failed');
    return found;
  };
  const now = options.now ?? Date.now;

  function records(): Promise<VersionRecord[]> {
    return withDatabase(factory(), async (db) => {
      const index = db.transaction(STORE).objectStore(STORE).index('docName');
      const rows = (await done(index.getAll(name))) as StoredVersion[];
      return rows
        .map(({ id, kind, label, createdAt, stateHash }) => ({
          id,
          kind,
          label,
          createdAt,
          stateHash,
        }))
        .sort((a, b) => b.createdAt - a.createdAt || (a.id < b.id ? -1 : 1));
    });
  }

  async function save(kind: VersionKind, label: string | null): Promise<VersionRecord> {
    const state = options.state();
    const version: VersionRecord = {
      id: createId(),
      kind,
      label,
      createdAt: now(),
      stateHash: await sha256(state),
    };
    await withDatabase(factory(), (db) => {
      const transaction = db.transaction(STORE, 'readwrite');
      const row: StoredVersion = { ...version, docName: name, state };
      transaction.objectStore(STORE).put(row);
      return finished(transaction);
    });
    return version;
  }

  return {
    async list() {
      return (await records()).map(info);
    },
    async create(label) {
      const normalised = normaliseVersionLabel(label);
      if (normalised === null) throw new VersionRequestError('invalid');
      const named = (await records()).filter((version) => version.kind === 'named');
      if (named.length >= MAX_NAMED_VERSIONS) throw new VersionRequestError('limit');
      const version = await save('named', normalised);
      notify(name);
      return info(version);
    },
    get(id) {
      return withDatabase(factory(), async (db) => {
        const row = (await done(db.transaction(STORE).objectStore(STORE).get([name, id]))) as
          StoredVersion | undefined;
        return row === undefined ? null : new Uint8Array(row.state);
      });
    },
    subscribe(listener) {
      let set = listeners.get(name);
      if (set === undefined) {
        set = new Set();
        listeners.set(name, set);
      }
      set.add(listener);
      return () => {
        set.delete(listener);
        if (set.size === 0) listeners.delete(name);
      };
    },
    async recordAuto(idle) {
      const versions = await records();
      if (!needsAutoVersion(versions, await sha256(options.state()), now(), idle)) return false;
      const saved = await save('auto', null);
      const prune = autoVersionsToPrune([saved, ...versions], now());
      if (prune.length > 0) {
        await withDatabase(factory(), (db) => {
          const transaction = db.transaction(STORE, 'readwrite');
          for (const id of prune) transaction.objectStore(STORE).delete([name, id]);
          return finished(transaction);
        });
      }
      notify(name);
      return true;
    },
  };
}
