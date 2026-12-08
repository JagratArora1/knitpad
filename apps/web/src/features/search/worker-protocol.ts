import type { Chunk } from './chunks.ts';
import type { Device, LoadStats, TextKind } from './embedder.ts';
import type { WeightsKind } from './models.ts';
import type { IndexResult, SearchHit } from './search-index.ts';

/** Messages to the search worker (M6, D56 and D57). */
export type WorkerRequest =
  | { t: 'load'; model: string; weights: WeightsKind; device: Device | 'auto' }
  | { t: 'embed'; id: number; texts: string[]; kind: TextKind }
  | { t: 'index'; id: number; workspaceId: string; docName: string; chunks: Chunk[] }
  | { t: 'retain'; id: number; workspaceId: string; docNames: string[] }
  | { t: 'search'; id: number; workspaceId: string; query: string; k: number };

/** Messages from it. Vectors travel as transferred buffers, not copies. */
export type WorkerReply =
  | { t: 'loaded'; device: Device; stats: LoadStats }
  | { t: 'embedded'; id: number; vectors: Float32Array[]; ms: number }
  | { t: 'indexed'; id: number; result: IndexResult }
  | { t: 'retained'; id: number; removed: number }
  | { t: 'found'; id: number; hits: SearchHit[]; ms: number }
  | { t: 'error'; id: number | null; message: string };
