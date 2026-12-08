import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { propertyParams } from '../../test/property.ts';
import { topK } from './top-k.ts';

describe('topK', () => {
  it('returns the best rows, highest score first', () => {
    const matrix = new Float32Array([1, 0, 0, 1, 0.6, 0.8, -1, 0]);
    const hits = topK(matrix, 2, new Float32Array([0, 1]), 2);
    expect(hits.map((hit) => hit.row)).toEqual([1, 2]);
    expect(hits[1]?.score).toBeCloseTo(0.8, 6);
  });

  it('handles k larger than the rows, k of 0, and an empty matrix', () => {
    const matrix = new Float32Array([1, 0, 0, 1]);
    expect(topK(matrix, 2, new Float32Array([1, 0]), 5).map((hit) => hit.row)).toEqual([0, 1]);
    expect(topK(matrix, 2, new Float32Array([1, 0]), 0)).toEqual([]);
    expect(topK(new Float32Array(0), 2, new Float32Array([1, 0]), 3)).toEqual([]);
  });

  it('checks the query’s dimensions', () => {
    expect(() => topK(new Float32Array(4), 2, new Float32Array(3), 1)).toThrow(/3 dims/);
  });

  it('agrees with sorting every score (property)', () => {
    const dims = 4;
    fc.assert(
      fc.property(
        fc.array(fc.array(fc.integer({ min: -5, max: 5 }), { minLength: dims, maxLength: dims }), {
          maxLength: 40,
        }),
        fc.array(fc.integer({ min: -5, max: 5 }), { minLength: dims, maxLength: dims }),
        fc.nat({ max: 12 }),
        (rows, query, k) => {
          const matrix = new Float32Array(rows.flat());
          const q = new Float32Array(query);
          const expected = rows
            .map((row, index) => ({
              row: index,
              score: row.reduce((s, x, d) => s + x * (query[d] ?? 0), 0),
            }))
            .sort((a, b) => b.score - a.score || a.row - b.row)
            .slice(0, k);
          expect(topK(matrix, dims, q, k)).toEqual(expected);
        },
      ),
      propertyParams(),
    );
  });
});
