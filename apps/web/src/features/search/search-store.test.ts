import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import { createSearchStore, SEARCH_DATABASE, type IndexedNote } from './search-store.ts';

const note = (docName: string, workspaceId: string, stateKey: string): IndexedNote => ({
  docName,
  workspaceId,
  stateKey,
  chunks: [{ kind: 'block', index: 0, hash: 'h', text: 'Launch review' }],
  vectors: new Float32Array([0.6, 0.8]),
});
const A = 'ws/workspace-01/note/note-aaaa';
const B = 'ws/workspace-01/note/note-bbbb';
const C = 'ws/workspace-02/note/note-cccc';

describe('search store', () => {
  it('keeps one record per note, found by workspace', async () => {
    const store = createSearchStore(new IDBFactory());
    await store.saveNote(note(A, 'workspace-01', 'one'));
    await store.saveNote(note(B, 'workspace-01', 'one'));
    await store.saveNote(note(C, 'workspace-02', 'one'));
    await store.saveNote(note(A, 'workspace-01', 'two'));

    expect((await store.note(A))?.stateKey).toBe('two');
    expect(Array.from((await store.note(A))?.vectors ?? [])).toEqual([
      Math.fround(0.6),
      Math.fround(0.8),
    ]);
    expect(await store.workspaceNotes('workspace-01')).toEqual([A, B]);
    expect((await store.workspace('workspace-02')).map((row) => row.docName)).toEqual([C]);

    await store.forgetNote(A);
    expect(await store.note(A)).toBeNull();
    expect(await store.workspaceNotes('workspace-01')).toEqual([B]);
  });

  it('lets the database be deleted while it is open, and starts afresh after', async () => {
    const factory = new IDBFactory();
    const store = createSearchStore(factory);
    await store.saveNote(note(A, 'workspace-01', 'one'));

    await new Promise<void>((resolve, reject) => {
      const request = factory.deleteDatabase(SEARCH_DATABASE);
      request.onsuccess = () => resolve();
      request.onerror = () => reject(new Error('delete failed'));
      request.onblocked = () => reject(new Error('the store kept the database open'));
    });

    expect(await store.note(A)).toBeNull();
    await store.saveNote(note(B, 'workspace-01', 'one'));
    expect(await store.workspaceNotes('workspace-01')).toEqual([B]);
  });
});
