import { listDocEntries, readDocEntry, readNoteTitle } from '@knitpad/shared';
import type * as Y from 'yjs';
import type { LocalStore } from '../../lib/local-store/index.ts';
import { noteDocName } from '../workspace/default-workspace.ts';
import { noteChunks } from './chunks.ts';
import type { EmbeddingWorker } from './embedding-worker.ts';

/** How long a note must stay unchanged before it is indexed again (M6 box 2, D57). */
export const REINDEX_DELAY_MS = 1_500;

/**
 * Keeps a workspace's notes in the search index (M6 box 2, D57), on the main thread: it reads
 * notes through the local store (the same Y.Doc the editor has, if it is open), turns them into
 * chunks and hands them to the search worker, which embeds only text it has no vector for.
 */
export interface NoteIndexer {
  /** Indexes every note (an unchanged one costs a lookup), then forgets deleted ones. */
  indexAll(): Promise<void>;
  /** Re-indexes a note once it has been left alone for the delay; each change restarts the wait. */
  noteChanged(noteId: string): void;
  /** Stops pending work and listening. What is indexed stays. */
  dispose(): void;
}

export function createNoteIndexer(options: {
  workspaceId: string;
  /** The workspace's index doc: which notes exist. */
  workspace: Y.Doc;
  localStore: LocalStore;
  worker: Pick<EmbeddingWorker, 'index' | 'retain'>;
  /** Failures land here (the caller shows them); indexing carries on with the next note. */
  onError: (error: Error) => void;
  delayMs?: number;
}): NoteIndexer {
  const { workspaceId, workspace, localStore, worker, onError } = options;
  const delayMs = options.delayMs ?? REINDEX_DELAY_MS;
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  let retainTimer: ReturnType<typeof setTimeout> | null = null;
  let disposed = false;

  const report = (error: unknown): void => {
    if (!disposed) onError(error instanceof Error ? error : new Error(String(error)));
  };

  async function indexNote(noteId: string): Promise<void> {
    const entry = readDocEntry(workspace, noteId);
    if (entry === null || entry.kind !== 'note' || entry.deletedAt !== null) return;
    const docName = noteDocName(workspaceId, noteId);
    // From this device only: indexing a note doesn't connect it to the sync server (M7, D59). A
    // note open in the editor is synced there, and its changes reach the indexer through it.
    const handle = localStore.openDoc(docName, { sync: false });
    let chunks;
    try {
      await handle.whenSynced;
      // The note's own title is the live one; the index entry's is the fallback for a note whose
      // meta isn't written yet.
      const title = readNoteTitle(handle.doc) || entry.title;
      chunks = noteChunks(handle.doc, title);
    } finally {
      void handle.destroy();
    }
    if (!disposed) await worker.index(workspaceId, docName, chunks);
  }

  function liveNoteNames(): string[] {
    return listDocEntries(workspace, { kind: 'note' }).map((entry) =>
      noteDocName(workspaceId, entry.id),
    );
  }

  // A note deleted here or on another device leaves the index once the workspace settles.
  const onWorkspaceUpdate = (): void => {
    if (retainTimer !== null) clearTimeout(retainTimer);
    retainTimer = setTimeout(() => {
      retainTimer = null;
      worker.retain(workspaceId, liveNoteNames()).catch(report);
    }, delayMs);
  };
  workspace.on('update', onWorkspaceUpdate);

  return {
    async indexAll() {
      for (const entry of listDocEntries(workspace, { kind: 'note' })) {
        if (disposed) return;
        try {
          await indexNote(entry.id);
        } catch (error) {
          report(error);
        }
      }
      if (!disposed) await worker.retain(workspaceId, liveNoteNames());
    },

    noteChanged(noteId) {
      if (disposed) return;
      const timer = timers.get(noteId);
      if (timer !== undefined) clearTimeout(timer);
      timers.set(
        noteId,
        setTimeout(() => {
          timers.delete(noteId);
          indexNote(noteId).catch(report);
        }, delayMs),
      );
    },

    dispose() {
      disposed = true;
      workspace.off('update', onWorkspaceUpdate);
      for (const timer of timers.values()) clearTimeout(timer);
      timers.clear();
      if (retainTimer !== null) clearTimeout(retainTimer);
    },
  };
}
