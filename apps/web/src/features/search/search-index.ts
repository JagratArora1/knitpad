import type { Chunk, ChunkKind } from './chunks.ts';
import type { TextKind } from './embedder.ts';
import type { SearchStore } from './search-store.ts';
import { topK } from './top-k.ts';

/**
 * The search index's logic (M6 boxes 2 and 3, D57), run in the search worker: index a note's
 * chunks, embedding only text that changed since the note was last indexed, and answer queries
 * over a workspace by brute-force cosine similarity. The workspace's vectors stay in memory as one
 * matrix until a change in that workspace drops it.
 */

export interface IndexRequest {
  readonly workspaceId: string;
  readonly docName: string;
  readonly chunks: readonly Chunk[];
}

export interface IndexResult {
  /** The note was indexed in this state already. */
  readonly skipped: boolean;
  /** Texts embedded now (the rest kept their vectors). */
  readonly embedded: number;
}

export interface SearchHit {
  readonly docName: string;
  readonly kind: ChunkKind;
  readonly index: number;
  readonly text: string;
  readonly score: number;
}

export interface SearchIndex {
  index(request: IndexRequest): Promise<IndexResult>;
  /** Drops indexed notes of a workspace that aren't in `docNames` (deleted ones). */
  retain(workspaceId: string, docNames: readonly string[]): Promise<number>;
  search(workspaceId: string, query: string, k: number): Promise<SearchHit[]>;
}

interface LoadedWorkspace {
  readonly rows: readonly Omit<SearchHit, 'score'>[];
  readonly matrix: Float32Array;
}

export function createSearchIndex(deps: {
  store: SearchStore;
  embed: (texts: string[], kind: TextKind) => Promise<Float32Array[]>;
  /** A key for a text's vector: changes with the text and with the model. */
  hashText: (text: string) => Promise<string>;
  dims: number;
}): SearchIndex {
  const { store, embed, hashText, dims } = deps;
  const loaded = new Map<string, Promise<LoadedWorkspace>>();
  // Writes run one at a time, so two updates of one note can't interleave.
  let queue: Promise<unknown> = Promise.resolve();
  function serial<T>(task: () => Promise<T>): Promise<T> {
    const run = queue.then(task, task);
    queue = run.catch(() => undefined);
    return run;
  }

  async function load(workspaceId: string): Promise<LoadedWorkspace> {
    const notes = await store.workspace(workspaceId);
    const rows: Omit<SearchHit, 'score'>[] = [];
    const total = notes.reduce((sum, note) => sum + note.chunks.length, 0);
    const matrix = new Float32Array(total * dims);
    for (const note of notes) {
      matrix.set(note.vectors.subarray(0, note.chunks.length * dims), rows.length * dims);
      for (const { kind, index, text } of note.chunks) {
        rows.push({ docName: note.docName, kind, index, text });
      }
    }
    return { rows, matrix };
  }

  return {
    index: (request) =>
      serial(async () => {
        const { workspaceId, docName, chunks } = request;
        // The state key hashes every chunk (and the model): an unchanged note, or an edit that
        // changed no text (formatting), costs one read.
        const stateKey = await hashText(JSON.stringify(chunks));
        const previous = await store.note(docName);
        if (previous?.stateKey === stateKey) return { skipped: true, embedded: 0 };

        // The vectors the note already has, by text hash.
        const known = new Map<string, Float32Array>();
        previous?.chunks.forEach((chunk, i) =>
          known.set(chunk.hash, previous.vectors.subarray(i * dims, (i + 1) * dims)),
        );
        const hashes = await Promise.all(chunks.map((chunk) => hashText(chunk.text)));
        const missing = new Map<string, string>();
        chunks.forEach((chunk, i) => {
          const hash = hashes[i] ?? '';
          if (!known.has(hash)) missing.set(hash, chunk.text);
        });
        if (missing.size > 0) {
          const embedded = await embed([...missing.values()], 'passage');
          [...missing.keys()].forEach((hash, i) => {
            const vector = embedded[i];
            if (vector === undefined) throw new Error('the embedder returned too few vectors');
            known.set(hash, vector);
          });
        }

        const vectors = new Float32Array(chunks.length * dims);
        hashes.forEach((hash, i) => vectors.set(known.get(hash) ?? [], i * dims));
        await store.saveNote({
          docName,
          workspaceId,
          stateKey,
          chunks: chunks.map(({ kind, index, text }, i) => ({
            kind,
            index,
            text,
            hash: hashes[i] ?? '',
          })),
          vectors,
        });
        loaded.delete(workspaceId);
        return { skipped: false, embedded: missing.size };
      }),

    retain: (workspaceId, docNames) =>
      serial(async () => {
        const keep = new Set(docNames);
        const gone = (await store.workspaceNotes(workspaceId)).filter((name) => !keep.has(name));
        for (const name of gone) await store.forgetNote(name);
        if (gone.length > 0) loaded.delete(workspaceId);
        return gone.length;
      }),

    async search(workspaceId, query, k) {
      const text = query.trim();
      if (text === '' || k <= 0) return [];
      let workspace = loaded.get(workspaceId);
      if (workspace === undefined) {
        workspace = load(workspaceId);
        loaded.set(workspaceId, workspace);
        workspace.catch(() => loaded.delete(workspaceId));
      }
      const [{ rows, matrix }, [vector]] = await Promise.all([workspace, embed([text], 'query')]);
      if (vector === undefined) return [];
      return topK(matrix, dims, vector, k).flatMap(({ row, score }) => {
        const hit = rows[row];
        return hit === undefined ? [] : [{ ...hit, score }];
      });
    },
  };
}
