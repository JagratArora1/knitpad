import { createEmbedder, type Embedder } from './embedder.ts';
import { CANDIDATE_MODELS, type EmbeddingModel } from './models.ts';
import { createSearchIndex, type SearchIndex } from './search-index.ts';
import { createSearchStore } from './search-store.ts';
import type { WorkerReply, WorkerRequest } from './worker-protocol.ts';

/**
 * The search worker (M6, D56 and D57): embedding, the vector store and ranking run here, off the
 * main thread, so typing never waits for the model. It loads one model when asked, then answers
 * requests; index writes run one at a time (search-index.ts).
 */

interface WorkerScope {
  onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null;
  postMessage(message: WorkerReply, transfer?: Transferable[]): void;
  readonly indexedDB: IDBFactory;
  readonly crypto: Crypto;
}

const scope = globalThis as unknown as WorkerScope;
let loaded: Promise<{ embedder: Embedder; index: SearchIndex }> | null = null;

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** A vector's key: SHA-256 of the model's name and revision and the text. */
async function hashFor(model: EmbeddingModel, text: string): Promise<string> {
  const bytes = new TextEncoder().encode(`${model.name}@${model.revision}\u0000${text}`);
  const digest = new Uint8Array(await scope.crypto.subtle.digest('SHA-256', bytes));
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function load(model: EmbeddingModel, embedder: Promise<Embedder>) {
  const ready = await embedder;
  const index = createSearchIndex({
    store: createSearchStore(scope.indexedDB),
    embed: (texts, kind) => ready.embed(texts, kind),
    hashText: (text) => hashFor(model, text),
    dims: model.dims,
  });
  return { embedder: ready, index };
}

async function handle(request: WorkerRequest): Promise<void> {
  if (request.t === 'load') {
    const model = CANDIDATE_MODELS.find((candidate) => candidate.name === request.model);
    if (model === undefined) {
      scope.postMessage({ t: 'error', id: null, message: `unknown model ${request.model}` });
      return;
    }
    loaded = load(
      model,
      createEmbedder({ model, weights: request.weights, device: request.device }),
    );
    try {
      const { embedder } = await loaded;
      scope.postMessage({ t: 'loaded', device: embedder.device, stats: embedder.stats });
    } catch (error) {
      scope.postMessage({ t: 'error', id: null, message: errorText(error) });
    }
    return;
  }
  const { id } = request;
  try {
    if (loaded === null) throw new Error('no model loaded');
    const { embedder, index } = await loaded;
    const start = performance.now();
    switch (request.t) {
      case 'embed': {
        const vectors = await embedder.embed(request.texts, request.kind);
        const ms = performance.now() - start;
        scope.postMessage(
          { t: 'embedded', id, vectors, ms },
          vectors.map((vector) => vector.buffer),
        );
        return;
      }
      case 'index': {
        const { workspaceId, docName, chunks } = request;
        const result = await index.index({ workspaceId, docName, chunks });
        scope.postMessage({ t: 'indexed', id, result });
        return;
      }
      case 'retain': {
        const removed = await index.retain(request.workspaceId, request.docNames);
        scope.postMessage({ t: 'retained', id, removed });
        return;
      }
      case 'search': {
        const hits = await index.search(request.workspaceId, request.query, request.k);
        scope.postMessage({ t: 'found', id, hits, ms: performance.now() - start });
        return;
      }
    }
  } catch (error) {
    scope.postMessage({ t: 'error', id, message: errorText(error) });
  }
}

scope.onmessage = (event) => {
  void handle(event.data);
};
