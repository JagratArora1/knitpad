import type { Chunk } from '../../features/search/chunks.ts';
import { startEmbeddingWorker } from '../../features/search/embedding-worker.ts';
import { SEARCH_MODEL } from '../../features/search/models.ts';
import type { IndexResult, SearchHit } from '../../features/search/search-index.ts';
import { createSearchStore } from '../../features/search/search-store.ts';
import { topK } from '../../features/search/top-k.ts';

/**
 * Search probes for end-to-end tests and benchmarks (M6, D57), in test builds only: they drive the
 * real search worker, the real model and the browser's IndexedDB.
 */

export interface SearchProbeOptions {
  workspaceId: string;
  notes: { docName: string; chunks: Chunk[] }[];
  queries: string[];
  k: number;
}

export interface SearchProbe {
  indexed: IndexResult[];
  results: { hits: SearchHit[]; ms: number }[];
}

/** Indexes the notes through a fresh worker, then runs each query, and stops the worker. */
export async function searchProbe(options: SearchProbeOptions): Promise<SearchProbe> {
  const worker = startEmbeddingWorker();
  try {
    await worker.ready;
    const indexed: IndexResult[] = [];
    for (const note of options.notes) {
      indexed.push(await worker.index(options.workspaceId, note.docName, note.chunks));
    }
    const results: SearchProbe['results'] = [];
    for (const query of options.queries) {
      results.push(await worker.search(options.workspaceId, query, options.k));
    }
    return { indexed, results };
  } finally {
    worker.terminate();
  }
}

export interface SearchBenchOptions {
  docs: number;
  chunksPerDoc: number;
  queries: string[];
  k: number;
  /** Seeds the random vectors, so every run stores the same index. */
  seed: number;
}

export interface SearchBench {
  chunks: number;
  dims: number;
  /** Writing every note's chunks and vectors to IndexedDB, one record and transaction per note. */
  writeMs: number;
  /** Reading the workspace's chunks and vectors back from IndexedDB into one matrix (main thread). */
  loadMs: number;
  /** Brute-force top-k over that matrix, per query, on the main thread. */
  topKMs: number[];
  /** The first search in a fresh worker (model ready): load the index, embed the query, rank. */
  coldSearchMs: number;
  /** Later searches in that worker: embed the query and rank. */
  warmSearchMs: number[];
}

/** mulberry32: a small seeded PRNG, so the stored vectors are the same in every run. */
function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * The 10k-chunk benchmark (PLAN M6 box 3): stores `docs × chunksPerDoc` chunks with random unit
 * vectors straight into the search database, then times loading and ranking them on the main
 * thread and searching them through the worker. The database must start empty.
 */
export async function searchBench(options: SearchBenchOptions): Promise<SearchBench> {
  const dims = SEARCH_MODEL.dims;
  const workspaceId = 'bench-workspace';
  const next = random(options.seed);
  const store = createSearchStore(indexedDB);
  const writeStart = performance.now();
  for (let d = 0; d < options.docs; d += 1) {
    const docName = `ws/${workspaceId}/note/bench-note-${String(d)}`;
    const vectors = new Float32Array(options.chunksPerDoc * dims);
    const chunks = [];
    for (let c = 0; c < options.chunksPerDoc; c += 1) {
      const row = vectors.subarray(c * dims, (c + 1) * dims);
      let norm = 0;
      for (let i = 0; i < dims; i += 1) {
        const value = next() * 2 - 1;
        row[i] = value;
        norm += value * value;
      }
      const scale = 1 / Math.sqrt(norm);
      for (let i = 0; i < dims; i += 1) row[i] = (row[i] ?? 0) * scale;
      chunks.push({
        kind: 'block' as const,
        index: c,
        hash: `bench-${String(d)}-${String(c)}`,
        text: `Block ${String(c)} of note ${String(d)}`,
      });
    }
    await store.saveNote({ docName, workspaceId, stateKey: 'bench', chunks, vectors });
  }
  const writeMs = performance.now() - writeStart;

  const loadStart = performance.now();
  const notes = await store.workspace(workspaceId);
  const rows = notes.reduce((sum, note) => sum + note.chunks.length, 0);
  const matrix = new Float32Array(rows * dims);
  let filled = 0;
  for (const note of notes) {
    matrix.set(note.vectors, filled * dims);
    filled += note.chunks.length;
  }
  const loadMs = performance.now() - loadStart;

  const topKMs: number[] = [];
  for (let q = 0; q < options.queries.length; q += 1) {
    const row = (q * 7919) % rows;
    const query = matrix.slice(row * dims, (row + 1) * dims);
    const start = performance.now();
    topK(matrix, dims, query, options.k);
    topKMs.push(performance.now() - start);
  }

  const worker = startEmbeddingWorker();
  try {
    await worker.ready;
    const [first, ...rest] = options.queries;
    const coldStart = performance.now();
    await worker.search(workspaceId, first ?? 'query', options.k);
    const coldSearchMs = performance.now() - coldStart;
    const warmSearchMs: number[] = [];
    for (const query of rest) {
      const start = performance.now();
      await worker.search(workspaceId, query, options.k);
      warmSearchMs.push(performance.now() - start);
    }
    return { chunks: rows, dims, writeMs, loadMs, topKMs, coldSearchMs, warmSearchMs };
  } finally {
    worker.terminate();
  }
}
