import type { AccountStore } from '../account/account-store.ts';
import type { SyncClient } from '../sync/sync-client.ts';
import type { LocalStore } from './local-store.ts';

/** IndexedDB databases that hold knitpad docs: y-indexeddb names each after its doc (`ws/…`). */
export const DOC_DATABASE_PREFIX = 'ws/';
/**
 * localStorage keys this app writes (identity, default workspace, account, share grants, …), and
 * its other IndexedDB databases: local versions (`knitpad:versions`, M5) and the search index
 * (`knitpad:search`, M6).
 */
export const STORAGE_PREFIX = 'knitpad:';

function deleteDatabase(factory: IDBFactory, name: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = factory.deleteDatabase(name);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error ?? new Error(`couldn't delete ${name}`));
  });
}

export class ClearDeviceError extends Error {
  override name = 'ClearDeviceError';
}

/**
 * Deletes everything knitpad keeps in this browser (M4, PLAN box 7): every doc's IndexedDB database,
 * the local version history (M5), the search index (M6), and the app's localStorage keys. Sync stops and open docs close first, so nothing writes while
 * the data goes. The service worker's cached app files stay: they hold no notes.
 */
export async function clearDevice(options: {
  localStore: LocalStore;
  sync: SyncClient | null;
  indexedDB?: IDBFactory | null;
  storage?: Storage | null;
}): Promise<{ databases: number }> {
  const factory = options.indexedDB === undefined ? safeIndexedDB() : options.indexedDB;
  const storage = options.storage === undefined ? safeLocalStorage() : options.storage;
  options.sync?.destroy();
  await options.localStore.closeAll();
  let deleted = 0;
  if (factory !== null) {
    if (typeof factory.databases !== 'function') {
      throw new ClearDeviceError('this browser cannot list its stored databases');
    }
    const names = (await factory.databases())
      .map((database) => database.name)
      .filter(
        (name): name is string =>
          name?.startsWith(DOC_DATABASE_PREFIX) === true ||
          name?.startsWith(STORAGE_PREFIX) === true,
      );
    await Promise.all(names.map((name) => deleteDatabase(factory, name)));
    deleted = names.length;
  }
  try {
    const keys: string[] = [];
    for (let i = 0; i < (storage?.length ?? 0); i += 1) {
      const key = storage?.key(i);
      if (key?.startsWith(STORAGE_PREFIX) === true) keys.push(key);
    }
    for (const key of keys) storage?.removeItem(key);
  } catch {
    // Storage blocked: nothing of ours is in it.
  }
  return { databases: deleted };
}

/**
 * "Sign out and clear this device": ends the session on the server first (only the server can, the
 * cookie is HttpOnly), and only then deletes the local data. Offline, it fails before deleting
 * anything, so the person isn't left signed in with nothing here.
 */
export async function signOutAndClear(options: {
  account: AccountStore;
  localStore: LocalStore;
  sync: SyncClient | null;
}): Promise<void> {
  await options.account.signOut();
  await clearDevice(options);
}

/** The browser's IndexedDB, or null where there is none (some private modes; the in-memory fallback). */
function safeIndexedDB(): IDBFactory | null {
  try {
    return 'indexedDB' in globalThis ? globalThis.indexedDB : null;
  } catch {
    return null;
  }
}

function safeLocalStorage(): Storage | null {
  try {
    return globalThis.localStorage;
  } catch {
    return null;
  }
}
