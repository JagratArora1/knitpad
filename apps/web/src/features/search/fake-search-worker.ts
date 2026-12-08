import { vi, type Mock } from 'vitest';
import type { EmbeddingWorker } from './embedding-worker.ts';
import type { SearchHit } from './search-index.ts';

/** The fake's members are plain properties, so tests can pass them to `expect` unbound. */
export interface FakeSearchWorker {
  readonly ready: EmbeddingWorker['ready'];
  readonly embed: EmbeddingWorker['embed'];
  readonly index: Mock<EmbeddingWorker['index']>;
  readonly retain: Mock<EmbeddingWorker['retain']>;
  readonly search: Mock<EmbeddingWorker['search']>;
  readonly terminate: Mock<EmbeddingWorker['terminate']>;
}

/** A stand-in for the search worker in jsdom tests (no workers, no model). Tests only. */
export function fakeSearchWorker(
  options: { hits?: SearchHit[]; ready?: Promise<unknown> } = {},
): FakeSearchWorker {
  const ready = (options.ready ?? Promise.resolve()).then(() => ({
    device: 'wasm' as const,
    stats: { modelBytes: 0, runtimeMs: 0, filesMs: 0, sessionMs: 0, totalMs: 0 },
  }));
  ready.catch(() => undefined);
  return {
    ready,
    embed: () => Promise.resolve({ vectors: [], ms: 0 }),
    index: vi.fn<EmbeddingWorker['index']>(() => Promise.resolve({ skipped: false, embedded: 1 })),
    retain: vi.fn<EmbeddingWorker['retain']>(() => Promise.resolve(0)),
    search: vi.fn<EmbeddingWorker['search']>(() =>
      Promise.resolve({ hits: options.hits ?? [], ms: 1 }),
    ),
    terminate: vi.fn<EmbeddingWorker['terminate']>(),
  };
}
