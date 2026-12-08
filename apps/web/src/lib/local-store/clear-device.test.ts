import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it, vi } from 'vitest';
import type { AccountStore } from '../account/account-store.ts';
import { AccountApiError } from '../account/account-api.ts';
import { createSearchStore, SEARCH_DATABASE } from '../../features/search/search-store.ts';
import { localVersionSource, VERSIONS_DATABASE } from '../versions/local-versions.ts';
import { clearDevice, signOutAndClear } from './clear-device.ts';
import { createLocalStore, indexeddbPersistence } from './local-store.ts';

const NOTE = 'ws/workspace-01/note/note-0001';
const BOARD = 'ws/workspace-01/board/board-001';

async function stored(factory: IDBFactory): Promise<string[]> {
  return (await factory.databases()).map((db) => db.name ?? '').sort();
}

/** A fresh IndexedDB with two docs written through the LocalStore, and one unrelated database. */
async function deviceWithData() {
  const factory = new IDBFactory();
  vi.stubGlobal('indexedDB', factory);
  const localStore = createLocalStore(indexeddbPersistence);
  for (const name of [NOTE, BOARD]) {
    const handle = localStore.openDoc(name);
    await handle.whenSynced;
    handle.doc.getText('t').insert(0, `content of ${name}`);
  }
  await localVersionSource(NOTE, { state: () => new Uint8Array([1]), indexedDB: factory }).create(
    'Saved',
  );
  await createSearchStore(factory).saveNote({
    docName: NOTE,
    workspaceId: 'workspace-01',
    stateKey: 'k',
    chunks: [{ kind: 'block', index: 0, hash: 'h', text: 'x' }],
    vectors: new Float32Array([1]),
  });
  await new Promise<void>((resolve, reject) => {
    const other = factory.open('someone-else');
    other.onsuccess = () => {
      other.result.close();
      resolve();
    };
    other.onerror = () => reject(new Error('open failed'));
  });
  localStorage.setItem('knitpad:identity', '{}');
  localStorage.setItem('knitpad:shares', '[]');
  localStorage.setItem('other-app', 'keep');
  return { factory, localStore };
}

describe('clearing this device', () => {
  it('deletes every doc database and the app keys, and nothing else', async () => {
    const { factory, localStore } = await deviceWithData();
    expect(await stored(factory)).toEqual([
      'knitpad:search',
      'knitpad:versions',
      'someone-else',
      BOARD,
      NOTE,
    ]);
    const destroy = vi.fn();

    const result = await clearDevice({
      localStore,
      sync: { destroy } as never,
      indexedDB: factory,
      storage: localStorage,
    });
    expect(result).toEqual({ databases: 4 });
    expect(VERSIONS_DATABASE).toBe('knitpad:versions');
    expect(SEARCH_DATABASE).toBe('knitpad:search');
    expect(destroy).toHaveBeenCalledTimes(1);
    expect(localStore.openNames()).toEqual([]);
    expect(await stored(factory)).toEqual(['someone-else']);
    expect(localStorage.getItem('knitpad:identity')).toBeNull();
    expect(localStorage.getItem('knitpad:shares')).toBeNull();
    expect(localStorage.getItem('other-app')).toBe('keep');

    // A doc opened again starts empty.
    const again = localStore.openDoc(NOTE);
    await again.whenSynced;
    expect(again.doc.getText('t').toJSON()).toBe('');
    await again.destroy();
    localStorage.clear();
    vi.unstubAllGlobals();
  });

  it('signs out on the server first, and clears nothing if that fails', async () => {
    const { factory, localStore } = await deviceWithData();
    const signOut = vi.fn((): Promise<void> => Promise.reject(new AccountApiError(0, 'network')));
    const account = { signOut } as unknown as AccountStore;
    await expect(signOutAndClear({ account, localStore, sync: null })).rejects.toMatchObject({
      code: 'network',
    });
    expect(await stored(factory)).toEqual([
      'knitpad:search',
      'knitpad:versions',
      'someone-else',
      BOARD,
      NOTE,
    ]);
    expect(localStorage.getItem('knitpad:identity')).toBe('{}');

    signOut.mockImplementation(() => Promise.resolve());
    await signOutAndClear({ account, localStore, sync: null });
    expect(await stored(factory)).toEqual(['someone-else']);
    localStorage.clear();
    vi.unstubAllGlobals();
  });
});
