import { addDocEntry, deleteDocEntry, setNoteTitle } from '@knitpad/shared';
import { Editor } from '@tiptap/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { LOCAL_ORIGIN } from '../../lib/crdt/origins.ts';
import { createLocalStore } from '../../lib/local-store/index.ts';
import { memoryPersistence } from '../../lib/local-store/memory-persistence.ts';
import { noteExtensions } from '../editor/extensions.ts';
import { noteDocName } from '../workspace/default-workspace.ts';
import type { Chunk } from './chunks.ts';
import { createNoteIndexer } from './note-indexer.ts';

const WORKSPACE_ID = 'workspace-01';
const editors: Editor[] = [];

function setup() {
  const workspace = new Y.Doc();
  const localStore = createLocalStore(memoryPersistence());
  const indexed: { docName: string; chunks: Chunk[] }[] = [];
  const worker = {
    index: vi.fn((_workspaceId: string, docName: string, chunks: Chunk[]) => {
      indexed.push({ docName, chunks });
      return Promise.resolve({ skipped: false, embedded: chunks.length });
    }),
    retain: vi.fn(() => Promise.resolve(0)),
  };
  const onError = vi.fn();
  const indexer = createNoteIndexer({
    workspaceId: WORKSPACE_ID,
    workspace,
    localStore,
    worker,
    onError,
    delayMs: 1_500,
  });

  /** Adds a note to the workspace and writes its body through the real editor. */
  async function addNote(id: string, title: string, html: string) {
    addDocEntry(workspace, { id, kind: 'note', title, createdAt: Date.now() }, LOCAL_ORIGIN);
    const handle = localStore.openDoc(noteDocName(WORKSPACE_ID, id));
    await handle.whenSynced;
    setNoteTitle(handle.doc, title, LOCAL_ORIGIN);
    const editor = new Editor({ extensions: noteExtensions(handle.doc) });
    editors.push(editor);
    editor.commands.setContent(html);
    return { doc: handle.doc, editor, release: () => handle.destroy() };
  }

  return { workspace, localStore, worker, indexed, onError, indexer, addNote };
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  for (const editor of editors.splice(0)) editor.destroy();
});

describe('note indexer', () => {
  it('indexes every live note with its title, then forgets the rest', async () => {
    const { indexer, indexed, worker, addNote, workspace } = setup();
    const first = await addNote('note-aaaa', 'Plans', '<p>Launch on Thursday</p>');
    const second = await addNote('note-bbbb', 'Shopping', '<p>Milk</p>');
    void first.release();
    void second.release();
    deleteDocEntry(workspace, 'note-bbbb', Date.now(), LOCAL_ORIGIN);

    await indexer.indexAll();
    expect(indexed).toEqual([
      {
        docName: noteDocName(WORKSPACE_ID, 'note-aaaa'),
        chunks: [
          { kind: 'title', index: -1, text: 'Plans' },
          { kind: 'block', index: 0, text: 'Launch on Thursday' },
        ],
      },
    ]);
    expect(worker.retain).toHaveBeenLastCalledWith(WORKSPACE_ID, [
      noteDocName(WORKSPACE_ID, 'note-aaaa'),
    ]);
    indexer.dispose();
  });

  it('waits until a note has been left alone before indexing it again', async () => {
    const { indexer, indexed, addNote } = setup();
    const note = await addNote('note-aaaa', 'Plans', '<p>Draft</p>');

    for (const text of ['Draft one', 'Draft two', 'Draft three']) {
      note.editor.commands.setContent(`<p>${text}</p>`);
      indexer.noteChanged('note-aaaa');
      await vi.advanceTimersByTimeAsync(1_000);
    }
    expect(indexed).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(600);
    expect(indexed.map(({ chunks }) => chunks.at(-1)?.text)).toEqual(['Draft three']);
    indexer.dispose();
  });

  it('forgets a deleted note once the workspace has settled', async () => {
    const { indexer, worker, workspace, addNote } = setup();
    await addNote('note-aaaa', 'Plans', '<p>Draft</p>');
    await vi.advanceTimersByTimeAsync(2_000);
    worker.retain.mockClear();

    deleteDocEntry(workspace, 'note-aaaa', Date.now(), LOCAL_ORIGIN);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(worker.retain).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(600);
    expect(worker.retain).toHaveBeenCalledWith(WORKSPACE_ID, []);
    indexer.dispose();
  });

  it('reports a failure and goes on with the next note', async () => {
    const { indexer, indexed, worker, onError, addNote } = setup();
    await addNote('note-aaaa', 'One', '<p>First</p>');
    await addNote('note-bbbb', 'Two', '<p>Second</p>');
    worker.index.mockRejectedValueOnce(new Error('disk full'));

    await indexer.indexAll();
    expect(onError).toHaveBeenCalledWith(new Error('disk full'));
    expect(worker.index).toHaveBeenCalledTimes(2);
    expect(indexed.map(({ docName }) => docName)).toEqual([noteDocName(WORKSPACE_ID, 'note-bbbb')]);
    indexer.dispose();
  });

  it('does nothing after dispose', async () => {
    const { indexer, indexed, worker, addNote } = setup();
    await addNote('note-aaaa', 'Plans', '<p>Draft</p>');
    indexer.noteChanged('note-aaaa');
    indexer.dispose();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(indexed).toHaveLength(0);
    expect(worker.retain).not.toHaveBeenCalled();
  });
});
