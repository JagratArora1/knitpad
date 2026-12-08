/**
 * Brute-force nearest neighbours (M6 box 3, D57): the dot product of a unit query with every unit
 * row of `matrix` (row-major, `dims` wide), keeping the best `k`. At 10,000 chunks of 384
 * dimensions that is under four million multiply-adds per query, so no approximate index is
 * needed (bench/results/search-top-k-*).
 */
export interface Hit {
  readonly row: number;
  readonly score: number;
}

export function topK(matrix: Float32Array, dims: number, query: Float32Array, k: number): Hit[] {
  if (query.length !== dims)
    throw new Error(`query has ${String(query.length)} dims, not ${String(dims)}`);
  const rows = Math.floor(matrix.length / dims);
  const best: Hit[] = [];
  if (k <= 0) return best;
  for (let row = 0; row < rows; row += 1) {
    const offset = row * dims;
    let score = 0;
    for (let d = 0; d < dims; d += 1) score += (matrix[offset + d] ?? 0) * (query[d] ?? 0);
    if (best.length === k && score <= (best[k - 1]?.score ?? -Infinity)) continue;
    // Insert in order: highest score first, earlier row first among equals.
    let at = best.length;
    while (at > 0 && (best[at - 1]?.score ?? Infinity) < score) at -= 1;
    best.splice(at, 0, { row, score });
    if (best.length > k) best.pop();
  }
  return best;
}
