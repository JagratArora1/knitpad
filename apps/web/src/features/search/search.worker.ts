import { createEmbedder, type Embedder } from './embedder.ts';
import { CANDIDATE_MODELS } from './models.ts';
import type { WorkerReply, WorkerRequest } from './worker-protocol.ts';

/**
 * The search worker (M6, D56): embedding runs here, off the main thread, so typing never waits
 * for the model. It loads one model when asked and then answers embed requests in order.
 */

interface WorkerScope {
  onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null;
  postMessage(message: WorkerReply, transfer?: Transferable[]): void;
}

const scope = globalThis as unknown as WorkerScope;
let embedder: Promise<Embedder> | null = null;

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function handle(request: WorkerRequest): Promise<void> {
  if (request.t === 'load') {
    const model = CANDIDATE_MODELS.find((candidate) => candidate.name === request.model);
    if (model === undefined) {
      scope.postMessage({ t: 'error', id: null, message: `unknown model ${request.model}` });
      return;
    }
    embedder = createEmbedder({ model, weights: request.weights, device: request.device });
    try {
      const loaded = await embedder;
      scope.postMessage({ t: 'loaded', device: loaded.device, stats: loaded.stats });
    } catch (error) {
      scope.postMessage({ t: 'error', id: null, message: errorText(error) });
    }
    return;
  }
  try {
    if (embedder === null) throw new Error('no model loaded');
    const loaded = await embedder;
    const start = performance.now();
    const vectors = await loaded.embed(request.texts, request.kind);
    const ms = performance.now() - start;
    scope.postMessage(
      { t: 'embedded', id: request.id, vectors, ms },
      vectors.map((vector) => vector.buffer),
    );
  } catch (error) {
    scope.postMessage({ t: 'error', id: request.id, message: errorText(error) });
  }
}

scope.onmessage = (event) => {
  void handle(event.data);
};
