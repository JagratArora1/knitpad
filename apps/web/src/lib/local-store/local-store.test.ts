import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as Y from 'yjs';
import { createLocalStore, type Persistence, type PersistenceFactory } from './local-store.ts';

const NOTE = 'ws/workspace-01/note/note-0001';
const OTHER = 'ws/workspace-01/note/note-0002';

beforeEach(() => {
  // A fresh, empty IndexedDB for every test.
  globalThis.indexedDB = new IDBFactory();
});

function textOf(doc: Y.Doc): string {
  return doc.getText('t').toJSON();
}

describe('LocalStore on IndexedDB', () => {
  it('writes, closes, reopens and finds the same state', async () => {
    const first = createLocalStore();
    const a = first.openDoc(NOTE);
    await a.whenSynced;
    a.doc.getText('t').insert(0, 'hello');
    a.doc.getText('t').insert(5, ' world');
    await a.destroy();
    expect(first.openNames()).toEqual([]);

    // A new store is what a reload gets: nothing in memory, everything from IndexedDB.
    const second = createLocalStore();
    const b = second.openDoc(NOTE);
    await b.whenSynced;
    expect(textOf(b.doc)).toBe('hello world');
    expect(b.doc).not.toBe(a.doc);
    await b.destroy();
  });

  it('keeps docs with different names apart', async () => {
    const store = createLocalStore();
    const note = store.openDoc(NOTE);
    const other = store.openDoc(OTHER);
    await Promise.all([note.whenSynced, other.whenSynced]);
    note.doc.getText('t').insert(0, 'one');
    other.doc.getText('t').insert(0, 'two');
    await Promise.all([note.destroy(), other.destroy()]);

    const reopened = createLocalStore();
    const again = reopened.openDoc(OTHER);
    await again.whenSynced;
    expect(textOf(again.doc)).toBe('two');
    await again.destroy();
  });

  it('merges what two tabs wrote to the same doc', async () => {
    const tabA = createLocalStore().openDoc(NOTE);
    const tabB = createLocalStore().openDoc(NOTE);
    await Promise.all([tabA.whenSynced, tabB.whenSynced]);
    tabA.doc.getText('t').insert(0, 'A');
    tabB.doc.getText('t').insert(0, 'B');
    await Promise.all([tabA.destroy(), tabB.destroy()]);

    const reload = createLocalStore().openDoc(NOTE);
    await reload.whenSynced;
    expect([...textOf(reload.doc)].sort().join('')).toBe('AB');
    await reload.destroy();
  });
});

describe('LocalStore reference counting', () => {
  function spyPersistence(): {
    factory: PersistenceFactory;
    created: string[];
    destroyed: string[];
  } {
    const created: string[] = [];
    const destroyed: string[] = [];
    const factory: PersistenceFactory = (name): Persistence => {
      created.push(name);
      return {
        whenSynced: Promise.resolve(),
        destroy: () => {
          destroyed.push(name);
        },
      };
    };
    return { factory, created, destroyed };
  }

  it('shares one Y.Doc and one storage connection between views of a doc', async () => {
    const spy = spyPersistence();
    const store = createLocalStore(spy.factory);
    const first = store.openDoc(NOTE);
    const second = store.openDoc(NOTE);
    expect(second.doc).toBe(first.doc);
    expect(second.whenSynced).toBe(first.whenSynced);
    expect(spy.created).toEqual([NOTE]);

    await first.destroy();
    expect(spy.destroyed).toEqual([]);
    expect(store.openNames()).toEqual([NOTE]);

    const onDestroy = vi.fn();
    second.doc.on('destroy', onDestroy);
    await second.destroy();
    expect(spy.destroyed).toEqual([NOTE]);
    expect(onDestroy).toHaveBeenCalledTimes(1);
    expect(store.openNames()).toEqual([]);
  });

  it('ignores a second destroy of the same handle', async () => {
    const spy = spyPersistence();
    const store = createLocalStore(spy.factory);
    const first = store.openDoc(NOTE);
    const second = store.openDoc(NOTE);
    await first.destroy();
    await first.destroy();
    // `second` still holds the doc open.
    expect(spy.destroyed).toEqual([]);
    expect(store.openNames()).toEqual([NOTE]);
    await second.destroy();
    expect(spy.destroyed).toEqual([NOTE]);
  });

  it('opens a fresh doc after the last view closed', async () => {
    const spy = spyPersistence();
    const store = createLocalStore(spy.factory);
    const first = store.openDoc(NOTE);
    await first.destroy();
    const second = store.openDoc(NOTE);
    expect(second.doc).not.toBe(first.doc);
    expect(spy.created).toEqual([NOTE, NOTE]);
    await second.destroy();
  });

  it('reuses a doc reopened before the close delay ends (StrictMode remount)', async () => {
    const spy = spyPersistence();
    const store = createLocalStore(spy.factory, { closeDelayMs: 50 });
    const first = store.openDoc(NOTE);
    const released = first.destroy();
    const second = store.openDoc(NOTE);
    await released;
    expect(second.doc).toBe(first.doc);
    expect(spy.created).toEqual([NOTE]);
    expect(spy.destroyed).toEqual([]);
    await second.destroy();
    expect(spy.destroyed).toEqual([NOTE]);
  });

  it('syncs a doc only once an open asks for it, and stops syncing when it closes', async () => {
    const attached: string[] = [];
    const detached: string[] = [];
    const store = createLocalStore(undefined, {
      attach: (name) => {
        attached.push(name);
        return () => detached.push(name);
      },
    });
    // The search indexer's open (M7, D59): from this device only.
    const background = store.openDoc(NOTE, { sync: false });
    await background.whenSynced;
    await Promise.resolve();
    expect(attached).toEqual([]);

    // The editor opens the same doc: now it syncs, once, however many views share it.
    const editor = store.openDoc(NOTE);
    const again = store.openDoc(NOTE);
    await editor.whenSynced;
    await Promise.resolve();
    expect(attached).toEqual([NOTE]);

    await Promise.all([editor.destroy(), again.destroy()]);
    expect(detached).toEqual([]);
    await background.destroy();
    expect(detached).toEqual([NOTE]);
  });

  it('reports a storage that cannot open through whenSynced, and still closes cleanly', async () => {
    const failing: PersistenceFactory = () => ({
      whenSynced: Promise.reject(new Error('IndexedDB is unavailable')),
      destroy: () => undefined,
    });
    const store = createLocalStore(failing);
    const handle = store.openDoc(NOTE);
    await expect(handle.whenSynced).rejects.toThrow('IndexedDB is unavailable');
    await handle.destroy();
    expect(store.openNames()).toEqual([]);
  });
});
