import { describe, expect, it } from 'vitest';
import { cosine, encodeBatch, normalise, poolEmbeddings, type TokenizerLike } from './embed.ts';

/** Splits on spaces; ids are word lengths; wraps in [CLS]=101 … [SEP]=102, as BERT does. */
const tokenizer: TokenizerLike = {
  encode(text) {
    const ids = [
      101,
      ...text
        .split(' ')
        .filter(Boolean)
        .map((word) => word.length),
      102,
    ];
    return { ids, attention_mask: ids.map(() => 1) };
  },
};

describe('encodeBatch', () => {
  it('pads to the longest text with a zero mask', () => {
    const encoded = encodeBatch(tokenizer, ['a bb', 'ccc'], 16);
    expect(encoded).toMatchObject({ batch: 2, length: 4 });
    expect([...encoded.inputIds]).toEqual([101n, 1n, 2n, 102n, 101n, 3n, 102n, 0n]);
    expect([...encoded.attentionMask]).toEqual([1n, 1n, 1n, 1n, 1n, 1n, 1n, 0n]);
    expect([...encoded.tokenTypeIds]).toEqual(new Array<bigint>(8).fill(0n));
  });

  it('cuts long texts but keeps the closing special token', () => {
    const encoded = encodeBatch(tokenizer, ['a bb ccc dddd eeeee'], 4);
    expect([...encoded.inputIds]).toEqual([101n, 1n, 2n, 102n]);
  });

  it('refuses a limit with no room for the special tokens', () => {
    expect(() => encodeBatch(tokenizer, ['a'], 1)).toThrow(/at least 2/);
  });
});

describe('poolEmbeddings', () => {
  // Two texts, three positions, two dims. The second text's last position is padding.
  const hidden = new Float32Array([3, 0, 0, 4, 3, 4, /* text 2 */ 0, 2, 2, 0, 100, 100]);
  const encoded = {
    batch: 2,
    length: 3,
    attentionMask: new BigInt64Array([1n, 1n, 1n, 1n, 1n, 0n]),
  };

  it('averages the real tokens, ignoring padding, then normalises', () => {
    const [first, second] = poolEmbeddings(hidden, encoded, 2, 'mean');
    // Means (2, 8/3) and (1, 1), each scaled to unit length.
    expect(Array.from(first ?? [])).toEqual([expect.closeTo(0.6, 6), expect.closeTo(0.8, 6)]);
    expect(Array.from(second ?? [])).toEqual([
      expect.closeTo(Math.SQRT1_2, 6),
      expect.closeTo(Math.SQRT1_2, 6),
    ]);
  });

  it('takes the first ([CLS]) token for CLS pooling', () => {
    const [first, second] = poolEmbeddings(hidden, encoded, 2, 'cls');
    expect(Array.from(first ?? [])).toEqual([1, 0]);
    expect(Array.from(second ?? [])).toEqual([0, 1]);
  });

  it('checks the hidden state’s shape', () => {
    expect(() => poolEmbeddings(new Float32Array(5), encoded, 2, 'mean')).toThrow(/expected 12/);
  });
});

describe('normalise and cosine', () => {
  it('makes unit vectors whose dot product is the cosine', () => {
    const a = normalise(new Float32Array([3, 4]));
    const b = normalise(new Float32Array([4, 3]));
    expect(cosine(a, a)).toBeCloseTo(1, 6);
    expect(cosine(a, b)).toBeCloseTo(24 / 25, 6);
  });

  it('leaves a zero vector at zero', () => {
    expect(Array.from(normalise(new Float32Array([0, 0])))).toEqual([0, 0]);
  });
});
