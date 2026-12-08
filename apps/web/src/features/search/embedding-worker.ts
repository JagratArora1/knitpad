import type { Device, LoadStats, TextKind } from './embedder.ts';
import {
  SEARCH_DEVICE,
  SEARCH_MODEL,
  SEARCH_WEIGHTS,
  type EmbeddingModel,
  type WeightsKind,
} from './models.ts';
import type { WorkerReply, WorkerRequest } from './worker-protocol.ts';

/** The main thread's handle on the search worker (M6, D56). */
export interface EmbeddingWorker {
  /** Settles once the model is loaded (or failed to load). */
  readonly ready: Promise<{ device: Device; stats: LoadStats }>;
  /** Unit-length vectors for `texts`, with the time the worker spent on them. */
  embed(texts: string[], kind: TextKind): Promise<{ vectors: Float32Array[]; ms: number }>;
  terminate(): void;
}

export function startEmbeddingWorker(
  options: { model?: EmbeddingModel; weights?: WeightsKind; device?: Device | 'auto' } = {},
): EmbeddingWorker {
  const worker = new Worker(new URL('./search.worker.ts', import.meta.url), { type: 'module' });
  const pending = new Map<
    number,
    {
      resolve: (value: { vectors: Float32Array[]; ms: number }) => void;
      reject: (e: Error) => void;
    }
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
    if (reply.t === 'embedded') request.resolve({ vectors: reply.vectors, ms: reply.ms });
    else request.reject(new Error(reply.message));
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

  return {
    ready,
    embed(texts, kind) {
      const id = nextId;
      nextId += 1;
      return new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject });
        const request: WorkerRequest = { t: 'embed', id, texts, kind };
        worker.postMessage(request);
      });
    },
    terminate() {
      worker.terminate();
      failAll(new Error('the search worker was stopped'));
    },
  };
}
