import type { Chunk } from './chunks.ts';
import type { Device, LoadStats, TextKind } from './embedder.ts';
import {
  SEARCH_DEVICE,
  SEARCH_MODEL,
  SEARCH_WEIGHTS,
  type EmbeddingModel,
  type WeightsKind,
} from './models.ts';
import type { IndexResult, SearchHit } from './search-index.ts';
import type { WorkerReply, WorkerRequest } from './worker-protocol.ts';

/** Requests that get a reply, without the id the client adds. */
type Call = WorkerRequest extends infer R
  ? R extends { id: number }
    ? Omit<R, 'id'>
    : never
  : never;
type Answer = Exclude<WorkerReply, { t: 'loaded' } | { t: 'error' }>;

/** The main thread's handle on the search worker (M6, D56 and D57). */
export interface EmbeddingWorker {
  /** Settles once the model is loaded (or failed to load). */
  readonly ready: Promise<{ device: Device; stats: LoadStats }>;
  /** Unit-length vectors for `texts`, with the time the worker spent on them. */
  embed(texts: string[], kind: TextKind): Promise<{ vectors: Float32Array[]; ms: number }>;
  /** Indexes a note's chunks, embedding only text that has no vector yet. */
  index(workspaceId: string, docName: string, chunks: Chunk[]): Promise<IndexResult>;
  /** Forgets a workspace's indexed notes that aren't in `docNames`; returns how many. */
  retain(workspaceId: string, docNames: string[]): Promise<number>;
  /** The `k` chunks of a workspace closest to `query`, best first, with the worker's time. */
  search(workspaceId: string, query: string, k: number): Promise<{ hits: SearchHit[]; ms: number }>;
  terminate(): void;
}

export function startEmbeddingWorker(
  options: { model?: EmbeddingModel; weights?: WeightsKind; device?: Device | 'auto' } = {},
): EmbeddingWorker {
  const worker = new Worker(new URL('./search.worker.ts', import.meta.url), { type: 'module' });
  const pending = new Map<
    number,
    { resolve: (reply: Answer) => void; reject: (error: Error) => void }
  >();
  let nextId = 1;
  let settleReady: {
    resolve: (value: { device: Device; stats: LoadStats }) => void;
    reject: (error: Error) => void;
  } | null = null;
  const ready = new Promise<{ device: Device; stats: LoadStats }>((resolve, reject) => {
    settleReady = { resolve, reject };
  });

  function failAll(error: Error): void {
    settleReady?.reject(error);
    for (const request of pending.values()) request.reject(error);
    pending.clear();
  }

  worker.onmessage = (event: MessageEvent<WorkerReply>) => {
    const reply = event.data;
    if (reply.t === 'loaded') {
      settleReady?.resolve({ device: reply.device, stats: reply.stats });
      return;
    }
    if (reply.t === 'error' && reply.id === null) {
      // A load failure: nothing can be embedded.
      failAll(new Error(reply.message));
      return;
    }
    const { id } = reply;
    if (id === null) return;
    const request = pending.get(id);
    if (request === undefined) return;
    pending.delete(id);
    if (reply.t === 'error') request.reject(new Error(reply.message));
    else request.resolve(reply);
  };
  worker.onerror = (event) => {
    failAll(new Error(event.message || 'the search worker failed'));
  };

  const load: WorkerRequest = {
    t: 'load',
    model: (options.model ?? SEARCH_MODEL).name,
    weights: options.weights ?? SEARCH_WEIGHTS[0] ?? 'int8',
    device: options.device ?? SEARCH_DEVICE,
  };
  worker.postMessage(load);

  function call(message: Call): Promise<Answer> {
    const id = nextId;
    nextId += 1;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      const request: WorkerRequest = { ...message, id };
      worker.postMessage(request);
    });
  }

  /** A reply of the wrong kind is a bug in the worker. */
  function expect<T extends Answer['t']>(reply: Answer, t: T): Extract<Answer, { t: T }> {
    if (reply.t !== t) throw new Error(`the search worker answered ${reply.t}, not ${t}`);
    return reply as Extract<Answer, { t: T }>;
  }

  return {
    ready,
    async embed(texts, kind) {
      const { vectors, ms } = expect(await call({ t: 'embed', texts, kind }), 'embedded');
      return { vectors, ms };
    },
    async index(workspaceId, docName, chunks) {
      return expect(await call({ t: 'index', workspaceId, docName, chunks }), 'indexed').result;
    },
    async retain(workspaceId, docNames) {
      return expect(await call({ t: 'retain', workspaceId, docNames }), 'retained').removed;
    },
    async search(workspaceId, query, k) {
      const { hits, ms } = expect(await call({ t: 'search', workspaceId, query, k }), 'found');
      return { hits, ms };
    },
    terminate() {
      worker.terminate();
      failAll(new Error('the search worker was stopped'));
    },
  };
}
