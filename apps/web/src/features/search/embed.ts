import type { Pooling } from './models.ts';

/**
 * The parts of embedding that need no model (M6, D56): turning texts into one padded batch of
 * token ids, and the model's per-token output into one unit-length vector per text. Kept free of
 * the runtime so they can be tested exactly.
 */

/** What the embedder needs from a tokenizer (@huggingface/tokenizers' `Tokenizer` fits). */
export interface TokenizerLike {
  encode(text: string): { ids: number[]; attention_mask: number[] };
}

/** A batch ready for a BERT-style model: row-major `[batch, length]` int64 tensors. */
export interface EncodedBatch {
  readonly batch: number;
  readonly length: number;
  readonly inputIds: BigInt64Array;
  readonly attentionMask: BigInt64Array;
  readonly tokenTypeIds: BigInt64Array;
}

/** BERT's padding id. */
const PAD_ID = 0;

/**
 * Tokenizes `texts` (special tokens included) and pads them to the longest. A text longer than
 * `maxTokens` keeps its first tokens and its final special token ([SEP]), as the model expects.
 */
export function encodeBatch(
  tokenizer: TokenizerLike,
  texts: readonly string[],
  maxTokens: number,
): EncodedBatch {
  if (maxTokens < 2) throw new Error(`maxTokens must be at least 2, got ${String(maxTokens)}`);
  const rows = texts.map((text) => {
    const { ids } = tokenizer.encode(text);
    if (ids.length <= maxTokens) return ids;
    const last = ids[ids.length - 1] ?? PAD_ID;
    return [...ids.slice(0, maxTokens - 1), last];
  });
  const length = Math.max(1, ...rows.map((row) => row.length));
  const batch = rows.length;
  const inputIds = new BigInt64Array(batch * length);
  const attentionMask = new BigInt64Array(batch * length);
  rows.forEach((row, b) => {
    row.forEach((id, t) => {
      inputIds[b * length + t] = BigInt(id);
      attentionMask[b * length + t] = 1n;
    });
  });
  return {
    batch,
    length,
    inputIds,
    attentionMask,
    tokenTypeIds: new BigInt64Array(batch * length),
  };
}

/** Scales `vector` to unit length in place (a zero vector stays zero) and returns it. */
export function normalise(vector: Float32Array): Float32Array {
  let sum = 0;
  for (const value of vector) sum += value * value;
  const norm = Math.sqrt(sum);
  if (norm > 0) for (let i = 0; i < vector.length; i += 1) vector[i] = (vector[i] ?? 0) / norm;
  return vector;
}

/**
 * One unit-length vector per text from the model's last hidden state (`[batch, length, dims]`,
 * row-major): the mean of the real (unmasked) tokens' vectors, or the first token's ([CLS]).
 */
export function poolEmbeddings(
  hidden: Float32Array,
  encoded: Pick<EncodedBatch, 'batch' | 'length' | 'attentionMask'>,
  dims: number,
  pooling: Pooling,
): Float32Array[] {
  const { batch, length, attentionMask } = encoded;
  if (hidden.length !== batch * length * dims) {
    throw new Error(
      `hidden state has ${String(hidden.length)} values, expected ${String(batch * length * dims)}`,
    );
  }
  const vectors: Float32Array[] = [];
  for (let b = 0; b < batch; b += 1) {
    const vector = new Float32Array(dims);
    const row = b * length * dims;
    if (pooling === 'cls') {
      vector.set(hidden.subarray(row, row + dims));
    } else {
      let count = 0;
      for (let t = 0; t < length; t += 1) {
        if (attentionMask[b * length + t] !== 1n) continue;
        count += 1;
        const offset = row + t * dims;
        for (let d = 0; d < dims; d += 1) vector[d] = (vector[d] ?? 0) + (hidden[offset + d] ?? 0);
      }
      if (count > 0) for (let d = 0; d < dims; d += 1) vector[d] = (vector[d] ?? 0) / count;
    }
    vectors.push(normalise(vector));
  }
  return vectors;
}

/** Cosine similarity of two unit-length vectors: their dot product. */
export function cosine(a: Float32Array, b: Float32Array): number {
  if (a.length !== b.length) throw new Error('vectors differ in length');
  let dot = 0;
  for (let i = 0; i < a.length; i += 1) dot += (a[i] ?? 0) * (b[i] ?? 0);
  return dot;
}
