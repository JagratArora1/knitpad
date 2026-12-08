import {
  addDocEntry,
  createId,
  ensureNoteMeta,
  formatDocName,
  isValidId,
  NOTE_FIELDS,
} from '@knitpad/shared';
import * as Y from 'yjs';
import type { Device, LoadStats, TextKind } from '../../features/search/embedder.ts';
import { startEmbeddingWorker } from '../../features/search/embedding-worker.ts';
import { CANDIDATE_MODELS, type WeightsKind } from '../../features/search/models.ts';
import { LOCAL_ORIGIN } from '../crdt/origins.ts';
import type { LocalStore } from '../local-store/index.ts';
import type { SyncState, SyncStatusSource } from '../sync/sync-client.ts';
import { fillLargeNote } from './large-note.ts';
import {
  searchBench,
  searchProbe,
  type SearchBench,
  type SearchBenchOptions,
  type SearchProbe,
  type SearchProbeOptions,
} from './search-probes.ts';

/**
 * What end-to-end tests read through `window.__knitpad` (M3, D44). Only builds made with
 * `KNITPAD_TEST_HOOK=1` (Playwright's) include this module; production bundles don't, and
 * `scripts/check-bundle.mjs` plus the deploy smoke check assert that.
 */
export interface KnitpadTestHook {
  /** The doc name of the note at `location` (`/w/<ws>/n/<id>`), or null elsewhere. */
  readonly currentNote: () => string | null;
  /** A note doc's shared content (the XML fragment as a string) and meta, once loaded locally. */
  readonly noteJson: (name?: string) => Promise<NoteJson>;
  /** A hash of the doc's state vector: equal hashes mean the same set of changes. */
  readonly stateVectorHash: (name?: string) => Promise<string>;
  /** The status pill's state, or null when the app runs local-only. */
  readonly syncState: () => SyncState | null;
  /**
   * Appends a paragraph of `text` to a note's shared content, straight into the Y.Doc: past the
   * editor and its read-only mode, as a modified client could. The e2e sharing spec uses it to
   * check that the sync server drops a viewer's changes (M4, D51).
   */
  readonly forceText: (text: string, name?: string) => Promise<void>;
  /**
   * Starts a fresh search worker, loads a model, embeds each batch in turn, and stops it (M6,
   * D56): the e2e search spec and the embedding benchmark (bench/embedding-spike.ts) use it.
   */
  readonly embeddingProbe: (options: EmbeddingProbeOptions) => Promise<EmbeddingProbe>;
  /** Indexes chunks and runs queries through a fresh search worker (M6, D57; search-probes.ts). */
  readonly searchProbe: (options: SearchProbeOptions) => Promise<SearchProbe>;
  /** The 10k-chunk search benchmark (bench/search-top-k.ts; search-probes.ts). */
  readonly searchBench: (options: SearchBenchOptions) => Promise<SearchBench>;
  /**
   * Adds a note of `blocks` generated text blocks to a workspace on this device, stored as the app
   * stores notes (M7 box 1, D59; large-note.ts), and returns its id.
   */
  readonly seedLargeNote: (options: {
    workspaceId: string;
    blocks: number;
    seed: number;
    title: string;
  }) => Promise<string>;
}

export interface EmbeddingProbeOptions {
  /** A candidate model's name; the app's search model when absent. */
  model?: string;
  weights?: WeightsKind;
  device?: Device | 'auto';
  batches: string[][];
  kind?: TextKind;
}

export interface EmbeddingProbe {
  device: Device;
  stats: LoadStats;
  /** Wall time from starting the worker to the model being ready, as the page sees it. */
  readyMs: number;
  /** The worker's time for each batch. */
  batchMs: number[];
  /** The first batch's vectors, as plain arrays. */
  vectors: number[][];
}

export interface NoteJson {
  content: string;
  meta: Record<string, unknown>;
}

declare global {
  interface Window {
    __knitpad?: KnitpadTestHook;
  }
}

const NOTE_PATH = /^\/w\/([^/]+)\/n\/([^/]+)\/?$/;

export function noteNameFromPath(pathname: string): string | null {
  const match = NOTE_PATH.exec(pathname);
  const [, workspaceId, docId] = match ?? [];
  if (workspaceId === undefined || docId === undefined) return null;
  if (!isValidId(workspaceId) || !isValidId(docId)) return null;
  return formatDocName({ workspaceId, kind: 'note', docId });
}

/** FNV-1a, 64-bit: a short, stable fingerprint (not a security hash). */
function fnv1a64(text: string): string {
  let hash = 0xcbf29ce484222325n;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= BigInt(text.charCodeAt(i));
    hash = BigInt.asUintN(64, hash * 0x100000001b3n);
  }
  return hash.toString(16).padStart(16, '0');
}

/** The state vector as sorted `client:clock` pairs, so equal sets of changes give equal strings. */
export function stateVectorKey(doc: Y.Doc): string {
  return [...Y.decodeStateVector(Y.encodeStateVector(doc)).entries()]
    .sort(([a], [b]) => a - b)
    .map(([client, clock]) => `${String(client)}:${String(clock)}`)
    .join(',');
}

export function createTestHook(options: {
  localStore: LocalStore;
  sync: SyncStatusSource | null;
  pathname?: () => string;
}): KnitpadTestHook {
  const pathname = options.pathname ?? (() => window.location.pathname);
  const currentNote = () => noteNameFromPath(pathname());

  /** Reads a doc through the LocalStore: the live, shared Y.Doc when the doc is open. */
  async function withDoc<T>(name: string | undefined, read: (doc: Y.Doc) => T): Promise<T> {
    const target = name ?? currentNote();
    if (target === null) throw new Error('no note is open and no doc name was given');
    const handle = options.localStore.openDoc(target);
    try {
      await handle.whenSynced;
      return read(handle.doc);
    } finally {
      await handle.destroy();
    }
  }

  return {
    currentNote,
    noteJson: (name) =>
      withDoc(name, (doc) => ({
        content: doc.getXmlFragment(NOTE_FIELDS.content).toJSON(),
        meta: doc.getMap(NOTE_FIELDS.meta).toJSON(),
      })),
    stateVectorHash: (name) => withDoc(name, (doc) => fnv1a64(stateVectorKey(doc))),
    syncState: () => options.sync?.getSnapshot() ?? null,
    forceText: (text, name) =>
      withDoc(name, (doc) => {
        doc.transact(() => {
          const content = doc.getXmlFragment(NOTE_FIELDS.content);
          const paragraph = new Y.XmlElement('paragraph');
          paragraph.insert(0, [new Y.XmlText(text)]);
          content.insert(content.length, [paragraph]);
        }, LOCAL_ORIGIN);
      }),
    async embeddingProbe({ model, weights, device, batches, kind = 'passage' }) {
      const chosen =
        model === undefined ? undefined : CANDIDATE_MODELS.find((m) => m.name === model);
      if (model !== undefined && chosen === undefined) throw new Error(`unknown model ${model}`);
      const start = performance.now();
      const worker = startEmbeddingWorker({
        ...(chosen === undefined ? {} : { model: chosen }),
        ...(weights === undefined ? {} : { weights }),
        ...(device === undefined ? {} : { device }),
      });
      try {
        const loaded = await worker.ready;
        const readyMs = performance.now() - start;
        const batchMs: number[] = [];
        let vectors: number[][] = [];
        for (const [index, batch] of batches.entries()) {
          const result = await worker.embed(batch, kind);
          batchMs.push(result.ms);
          if (index === 0) vectors = result.vectors.map((vector) => Array.from(vector));
        }
        return { device: loaded.device, stats: loaded.stats, readyMs, batchMs, vectors };
      } finally {
        worker.terminate();
      }
    },
    searchProbe,
    searchBench,
    async seedLargeNote({ workspaceId, blocks, seed, title }) {
      const docId = createId();
      const createdAt = Date.now();
      const workspace = options.localStore.openDoc(
        formatDocName({ workspaceId, kind: 'workspace', docId: workspaceId }),
      );
      const note = options.localStore.openDoc(formatDocName({ workspaceId, kind: 'note', docId }));
      try {
        await Promise.all([workspace.whenSynced, note.whenSynced]);
        ensureNoteMeta(note.doc, { title, createdAt }, LOCAL_ORIGIN);
        fillLargeNote(note.doc, { blocks, seed, origin: LOCAL_ORIGIN });
        addDocEntry(workspace.doc, { id: docId, kind: 'note', title, createdAt }, LOCAL_ORIGIN);
      } finally {
        await Promise.all([workspace.destroy(), note.destroy()]);
      }
      return docId;
    },
  };
}

export function installTestHook(options: Parameters<typeof createTestHook>[0]): void {
  window.__knitpad = createTestHook(options);
}
