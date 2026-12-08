import 'fake-indexeddb/auto';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { render, screen } from '@testing-library/react';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppRouter } from '../../router.tsx';
import { durablePersistence, type PersistableStorage } from './durable-persistence.ts';
import { createLocalStore, type PersistenceFactory } from './local-store.ts';
import { memoryPersistence } from './memory-persistence.ts';
import { preloadLazyRoutes } from '../../test/lazy-routes.ts';

const NOTE = 'ws/workspace-01/note/note-0001';

function fakeStorage(alreadyPersisted = false) {
  const storage = {
    persisted: vi.fn(() => Promise.resolve(alreadyPersisted)),
    persist: vi.fn(() => Promise.resolve(true)),
  } satisfies PersistableStorage;
  return storage;
}

const hanging: PersistenceFactory = () => ({
  whenSynced: new Promise(() => undefined),
  destroy: () => undefined,
});

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
});

afterEach(() => {
  vi.restoreAllMocks();
});

beforeAll(preloadLazyRoutes);

describe('durablePersistence', () => {
  it('uses IndexedDB when it opens, and reports persistent storage', async () => {
    const durable = durablePersistence({ storage: null });
    const store = createLocalStore(durable.factory);
    const handle = store.openDoc(NOTE);
    await handle.whenSynced;
    handle.doc.getText('t').insert(0, 'kept');
    await handle.destroy();
    expect(durable.health.getSnapshot()).toBe('persistent');

    const reopened = createLocalStore(durablePersistence({ storage: null }).factory).openDoc(NOTE);
    await reopened.whenSynced;
    expect(reopened.doc.getText('t').toJSON()).toBe('kept');
    await reopened.destroy();
  });

  it('falls back to memory when IndexedDB is unavailable, and says so', async () => {
    // @ts-expect-error -- simulating a browser without IndexedDB (some private modes)
    globalThis.indexedDB = undefined;
    const durable = durablePersistence({ storage: null });
    const listener = vi.fn();
    durable.health.subscribe(listener);
    const handle = createLocalStore(durable.factory).openDoc(NOTE);
    await handle.whenSynced;
    expect(durable.health.getSnapshot()).toBe('memory');
    expect(listener).toHaveBeenCalledTimes(1);

    // The doc still works for the session.
    handle.doc.getText('t').insert(0, 'still editable');
    expect(handle.doc.getText('t').toJSON()).toBe('still editable');
    await handle.destroy();
  });

  it('falls back when IndexedDB hangs past the timeout', async () => {
    const updates = new Map<string, Uint8Array[]>();
    const durable = durablePersistence({
      primary: hanging,
      fallback: memoryPersistence(updates),
      openTimeoutMs: 20,
      storage: null,
    });
    const handle = createLocalStore(durable.factory).openDoc(NOTE);
    await handle.whenSynced;
    expect(durable.health.getSnapshot()).toBe('memory');
    handle.doc.getText('t').insert(0, 'x');
    expect(updates.get(NOTE)).toHaveLength(1);
    await handle.destroy();
  });

  it('asks for persistent storage once, on the first local edit', async () => {
    const storage = fakeStorage();
    const durable = durablePersistence({ storage });
    const store = createLocalStore(durable.factory);
    const first = store.openDoc(NOTE);
    const second = store.openDoc('ws/workspace-01/note/note-0002');
    await Promise.all([first.whenSynced, second.whenSynced]);
    expect(storage.persist).not.toHaveBeenCalled();

    first.doc.getText('t').insert(0, 'a');
    second.doc.getText('t').insert(0, 'b');
    await vi.waitFor(() => expect(storage.persist).toHaveBeenCalledTimes(1));
    expect(storage.persisted).toHaveBeenCalledTimes(1);
    await Promise.all([first.destroy(), second.destroy()]);
  });

  it('does not ask again when storage is already persistent', async () => {
    const storage = fakeStorage(true);
    const handle = createLocalStore(durablePersistence({ storage }).factory).openDoc(NOTE);
    await handle.whenSynced;
    handle.doc.getText('t').insert(0, 'a');
    await vi.waitFor(() => expect(storage.persisted).toHaveBeenCalledTimes(1));
    expect(storage.persist).not.toHaveBeenCalled();
    await handle.destroy();
  });

  it('does not count loading stored state as an edit', async () => {
    const seed = createLocalStore(durablePersistence({ storage: null }).factory).openDoc(NOTE);
    await seed.whenSynced;
    seed.doc.getText('t').insert(0, 'stored');
    await seed.destroy();

    const storage = fakeStorage();
    const handle = createLocalStore(durablePersistence({ storage }).factory).openDoc(NOTE);
    await handle.whenSynced;
    expect(handle.doc.getText('t').toJSON()).toBe('stored');
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(storage.persisted).not.toHaveBeenCalled();
    await handle.destroy();
  });
});

describe('storage warning in the app', () => {
  it('appears once a doc falls back to memory', async () => {
    const durable = durablePersistence({ primary: hanging, openTimeoutMs: 20, storage: null });
    const router = createAppRouter({
      history: createMemoryHistory({ initialEntries: ['/w/workspace-test-01'] }),
      localStore: createLocalStore(durable.factory),
      storageHealth: durable.health,
    });
    render(<RouterProvider router={router} />);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'notes from now on are lost when you close this tab',
    );
    // The workspace still opens, on in-memory storage.
    expect(await screen.findByText('No notes yet.')).toBeInTheDocument();
  });
});
