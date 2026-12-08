import type * as Y from 'yjs';
import type { LocalStore } from '../../lib/local-store/index.ts';
import type { EmbeddingWorker } from './embedding-worker.ts';
import { createNoteIndexer, type NoteIndexer } from './note-indexer.ts';
import type { SearchHit } from './search-index.ts';

/**
 * Search in one workspace (M6 box 4, D58): starts the search worker and the note indexer when
 * search is first used, which downloads the model once. After that, a `knitpad:` flag in
 * localStorage makes later visits start it on their own, so the index stays current.
 */

/** Set once search has been used on this device; "clear this device" removes it. */
export const SEARCH_ENABLED_KEY = 'knitpad:search-enabled';

export type SearchStatus = 'off' | 'loading' | 'indexing' | 'ready' | 'failed';

export interface SearchSnapshot {
  readonly status: SearchStatus;
  /** Why the model couldn't load (`failed`), or that some notes couldn't be indexed. */
  readonly problem: string | null;
}

export interface SearchSession {
  readonly snapshot: () => SearchSnapshot;
  readonly subscribe: (listener: () => void) => () => void;
  /** Whether search was used here before, so it should start without being asked. */
  readonly wasEnabled: () => boolean;
  /** Starts the worker and indexes the workspace; does nothing if already started. */
  readonly start: () => void;
  /** The `k` best chunks for `query`; waits for the model. */
  readonly search: (query: string, k: number) => Promise<SearchHit[]>;
  /** Re-indexes a note a moment after it changes (only once search has started). */
  readonly noteChanged: (noteId: string) => void;
  /** Stops the worker and the indexer; `start` starts them again. */
  readonly stop: () => void;
}

const OFF: SearchSnapshot = { status: 'off', problem: null };

export function createSearchSession(options: {
  workspaceId: string;
  workspace: Y.Doc;
  localStore: LocalStore;
  startWorker: () => EmbeddingWorker;
  storage: Storage | null;
}): SearchSession {
  const { workspaceId, workspace, localStore, startWorker, storage } = options;
  const listeners = new Set<() => void>();
  let snapshot = OFF;
  let worker: EmbeddingWorker | null = null;
  let indexer: NoteIndexer | null = null;

  function set(next: Partial<SearchSnapshot>): void {
    snapshot = { ...snapshot, ...next };
    for (const listener of listeners) listener();
  }

  function message(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
  }

  function start(): void {
    if (worker !== null) return;
    try {
      storage?.setItem(SEARCH_ENABLED_KEY, '1');
    } catch {
      // Storage blocked: search just won't start by itself next time.
    }
    const started = startWorker();
    worker = started;
    set({ status: 'loading', problem: null });
    started.ready.then(
      () => {
        if (worker !== started) return;
        const notes = createNoteIndexer({
          workspaceId,
          workspace,
          localStore,
          worker: started,
          onError: () => set({ problem: 'Some notes couldn’t be indexed.' }),
        });
        indexer = notes;
        set({ status: 'indexing' });
        notes.indexAll().then(
          () => {
            if (indexer === notes) set({ status: 'ready' });
          },
          () => {
            if (indexer === notes)
              set({ status: 'ready', problem: 'Some notes couldn’t be indexed.' });
          },
        );
      },
      (error: unknown) => {
        if (worker === started) set({ status: 'failed', problem: message(error) });
      },
    );
  }

  return {
    snapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    wasEnabled() {
      try {
        return storage?.getItem(SEARCH_ENABLED_KEY) === '1';
      } catch {
        return false;
      }
    },
    start,
    async search(query, k) {
      start();
      const current = worker;
      if (current === null) return [];
      await current.ready;
      return (await current.search(workspaceId, query, k)).hits;
    },
    noteChanged(noteId) {
      indexer?.noteChanged(noteId);
    },
    stop() {
      indexer?.dispose();
      indexer = null;
      worker?.terminate();
      worker = null;
      if (snapshot !== OFF) set(OFF);
    },
  };
}
