import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it, vi } from 'vitest';
import type { Chunk } from './chunks.ts';
import { normalise } from './embed.ts';
import { createSearchIndex } from './search-index.ts';
import { createSearchStore } from './search-store.ts';

/**
 * A fake embedder over a tiny vocabulary: each known word is a dimension, so "similar" means
 * "shares words", and every call is recorded to check what got embedded.
 */
const WORDS = ['launch', 'review', 'milk', 'coffee', 'server', 'test'];
function fakeEmbed() {
  return vi.fn((texts: string[]) =>
    Promise.resolve(
      texts.map((text) =>
        normalise(
          new Float32Array(WORDS.map((word) => (text.toLowerCase().includes(word) ? 1 : 0))),
        ),
      ),
    ),
  );
}

function setup() {
  const store = createSearchStore(new IDBFactory());
  const embed = fakeEmbed();
  const index = createSearchIndex({
    store,
    embed,
    hashText: (text) => Promise.resolve(`h:${text}`),
    dims: WORDS.length,
  });
  return { store, embed, index };
}

const block = (index: number, text: string): Chunk => ({ kind: 'block', index, text });
const NOTE_A = 'ws/workspace-01/note/note-aaaa';
const NOTE_B = 'ws/workspace-01/note/note-bbbb';

describe('search index', () => {
  it('embeds only text it has no vector for, and skips an unchanged note', async () => {
    const { index, embed } = setup();
    const chunks = [block(0, 'Launch review Thursday'), block(1, 'Buy milk and coffee')];
    expect(await index.index({ workspaceId: 'workspace-01', docName: NOTE_A, chunks })).toEqual({
      skipped: false,
      embedded: 2,
    });

    // Same state: nothing to do.
    expect(await index.index({ workspaceId: 'workspace-01', docName: NOTE_A, chunks })).toEqual({
      skipped: true,
      embedded: 0,
    });

    // One block edited: only that block is embedded again.
    const edited = [chunks[0] as Chunk, block(1, 'Buy milk, coffee and bread')];
    expect(
      await index.index({
        workspaceId: 'workspace-01',
        docName: NOTE_A,
        chunks: edited,
      }),
    ).toEqual({ skipped: false, embedded: 1 });
    expect(embed.mock.calls.map(([texts]) => texts)).toEqual([
      ['Launch review Thursday', 'Buy milk and coffee'],
      ['Buy milk, coffee and bread'],
    ]);

    // Removing a block and moving one up embeds nothing: the text is the same.
    expect(
      await index.index({
        workspaceId: 'workspace-01',
        docName: NOTE_A,
        chunks: [block(0, 'Buy milk, coffee and bread')],
      }),
    ).toEqual({ skipped: false, embedded: 0 });
  });

  it('ranks a workspace’s chunks against a query, best first', async () => {
    const { index } = setup();
    await index.index({
      workspaceId: 'workspace-01',
      docName: NOTE_A,
      chunks: [
        { kind: 'title', index: -1, text: 'Shopping' },
        block(0, 'Buy milk and coffee'),
        block(1, 'Launch review Thursday'),
      ],
    });
    await index.index({
      workspaceId: 'workspace-02',
      docName: 'ws/workspace-02/note/note-cccc',
      chunks: [block(0, 'Launch review in another workspace')],
    });
    const hits = await index.search('workspace-01', 'when is the launch review?', 2);
    expect(hits[0]).toMatchObject({ docName: NOTE_A, index: 1, text: 'Launch review Thursday' });
    expect(hits[0]?.score).toBeCloseTo(1, 5);
    expect(hits.every((hit) => hit.docName.startsWith('ws/workspace-01/'))).toBe(true);
    expect(await index.search('workspace-01', '   ', 5)).toEqual([]);
  });

  it('sees changes made after a search (the cached matrix is dropped)', async () => {
    const { index } = setup();
    const at = (text: string) =>
      index.index({
        workspaceId: 'workspace-01',
        docName: NOTE_A,
        chunks: [block(0, text)],
      });
    await at('Buy milk');
    expect((await index.search('workspace-01', 'server test', 1))[0]?.score).toBeCloseTo(0, 5);
    await at('Server load test');
    expect((await index.search('workspace-01', 'server test', 1))[0]?.text).toBe(
      'Server load test',
    );
  });

  it('forgets deleted notes', async () => {
    const { index, store } = setup();
    await index.index({
      workspaceId: 'workspace-01',
      docName: NOTE_A,
      chunks: [block(0, 'Launch review')],
    });
    await index.index({
      workspaceId: 'workspace-01',
      docName: NOTE_B,
      chunks: [block(0, 'Buy milk')],
    });
    expect(await index.search('workspace-01', 'launch review', 5)).toHaveLength(2);
    expect(await index.retain('workspace-01', [NOTE_B])).toBe(1);
    expect(await store.note(NOTE_A)).toBeNull();
    const hits = await index.search('workspace-01', 'launch review', 5);
    expect(hits.map((hit) => hit.docName)).toEqual([NOTE_B]);
  });
});
