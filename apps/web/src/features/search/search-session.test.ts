import { addDocEntry } from '@knitpad/shared';
import { describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { LOCAL_ORIGIN } from '../../lib/crdt/origins.ts';
import { createLocalStore } from '../../lib/local-store/index.ts';
import { memoryPersistence } from '../../lib/local-store/memory-persistence.ts';
import { fakeSearchWorker } from './fake-search-worker.ts';
import { createSearchSession, SEARCH_ENABLED_KEY } from './search-session.ts';

function setup(worker = fakeSearchWorker()) {
  const workspace = new Y.Doc();
  addDocEntry(
    workspace,
    { id: 'note-aaaa', kind: 'note', title: 'Plans', createdAt: 1 },
    LOCAL_ORIGIN,
  );
  const storage = new Map<string, string>();
  const startWorker = vi.fn(() => worker);
  const session = createSearchSession({
    workspaceId: 'workspace-01',
    workspace,
    localStore: createLocalStore(memoryPersistence()),
    startWorker,
    storage: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => {
        storage.set(key, value);
      },
    } as Storage,
  });
  return { session, worker, startWorker, storage };
}

const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('search session', () => {
  it('starts nothing until search is used, then remembers that it was', async () => {
    const { session, startWorker, worker } = setup();
    expect(session.snapshot().status).toBe('off');
    expect(session.wasEnabled()).toBe(false);

    session.start();
    session.start();
    expect(startWorker).toHaveBeenCalledTimes(1);
    expect(session.snapshot().status).toBe('loading');
    expect(session.wasEnabled()).toBe(true);

    await vi.waitFor(() => expect(session.snapshot().status).toBe('ready'));
    // The workspace's one note was indexed, then the index pruned to the live notes.
    expect(worker.index).toHaveBeenCalledWith('workspace-01', 'ws/workspace-01/note/note-aaaa', [
      { kind: 'title', index: -1, text: 'Plans' },
    ]);
    expect(worker.retain).toHaveBeenCalledWith('workspace-01', ['ws/workspace-01/note/note-aaaa']);
    session.stop();
  });

  it('searches through the worker, starting it if needed', async () => {
    const hit = {
      docName: 'ws/workspace-01/note/note-aaaa',
      kind: 'block' as const,
      index: 0,
      text: 'Launch on Thursday',
      score: 0.8,
    };
    const { session, worker } = setup(fakeSearchWorker({ hits: [hit] }));
    expect(await session.search('launch', 5)).toEqual([hit]);
    expect(worker.search).toHaveBeenCalledWith('workspace-01', 'launch', 5);
    session.stop();
  });

  it('reports a model that fails to load', async () => {
    const { session } = setup(fakeSearchWorker({ ready: Promise.reject(new Error('no wasm')) }));
    session.start();
    await vi.waitFor(() =>
      expect(session.snapshot()).toEqual({ status: 'failed', problem: 'no wasm' }),
    );
    session.stop();
  });

  it('stops the worker and can start again', async () => {
    const { session, worker, startWorker } = setup();
    const listener = vi.fn();
    session.subscribe(listener);
    session.start();
    await settled();
    session.stop();
    expect(worker.terminate).toHaveBeenCalledTimes(1);
    expect(session.snapshot().status).toBe('off');
    session.start();
    expect(startWorker).toHaveBeenCalledTimes(2);
    expect(listener).toHaveBeenCalled();
    session.stop();
  });

  it('keeps the enabled flag under its knitpad: key, which clearing the device removes', () => {
    expect(SEARCH_ENABLED_KEY.startsWith('knitpad:')).toBe(true);
  });
});
