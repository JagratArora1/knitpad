import type { Device, LoadStats, TextKind } from './embedder.ts';
import type { WeightsKind } from './models.ts';

/** Messages to the search worker (M6, D56). */
export type WorkerRequest =
  | { t: 'load'; model: string; weights: WeightsKind; device: Device | 'auto' }
  | { t: 'embed'; id: number; texts: string[]; kind: TextKind };

/** Messages from it. Vectors travel as transferred buffers, not copies. */
export type WorkerReply =
  | { t: 'loaded'; device: Device; stats: LoadStats }
  | { t: 'embedded'; id: number; vectors: Float32Array[]; ms: number }
  | { t: 'error'; id: number | null; message: string };
