import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { isValidKey, KEY_DIGITS, keyBetween } from './fractional-index.ts';
import { propertyParams } from './test-support/property.ts';

/** A seeded random source, so a failing case replays. */
function seeded(seed: number): () => number {
  let state = seed >>> 0 || 1;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 2 ** 32;
  };
}

const validKey = fc
  .tuple(
    fc.array(fc.constantFrom(...KEY_DIGITS), { maxLength: 12 }),
    fc.constantFrom(...KEY_DIGITS.slice(1)),
  )
  .map(([body, last]) => body.join('') + last);

describe('fractional-index keys', () => {
  it('validates keys: base-62 digits, not empty, never ending in 0, at most 1024 long', () => {
    expect(isValidKey('V')).toBe(true);
    expect(isValidKey('0a9Z')).toBe(true);
    for (const bad of ['', 'V0', '0', 'a-b', 'é', 'x'.repeat(1025), 7, null]) {
      expect(isValidKey(bad)).toBe(false);
    }
  });

  it('makes a key for an empty list, and before and after any key', () => {
    const random = seeded(1);
    const first = keyBetween(null, null, random);
    expect(isValidKey(first)).toBe(true);
    expect(keyBetween(null, first, random) < first).toBe(true);
    expect(keyBetween(first, null, random) > first).toBe(true);
    // Edge digits: below the smallest one-digit key, above the largest.
    expect(keyBetween(null, '1', random) < '1').toBe(true);
    expect(keyBetween('z', null, random) > 'z').toBe(true);
    expect(keyBetween('V', 'W', random)).toMatch(/^V[0-9A-Za-z]+$/);
  });

  it('refuses invalid or out-of-order bounds', () => {
    expect(() => keyBetween('V0', null)).toThrow('invalid lower key');
    expect(() => keyBetween(null, '')).toThrow('invalid upper key');
    expect(() => keyBetween('W', 'V')).toThrow('lower key must sort before upper key');
    expect(() => keyBetween('V', 'V')).toThrow('lower key must sort before upper key');
  });

  it('always lands strictly between its bounds, as a valid key (property)', () => {
    fc.assert(
      fc.property(validKey, validKey, fc.integer(), (x, y, seed) => {
        fc.pre(x !== y);
        const [lower, upper] = x < y ? [x, y] : [y, x];
        const key = keyBetween(lower, upper, seeded(seed));
        expect(isValidKey(key)).toBe(true);
        expect(lower < key && key < upper).toBe(true);
      }),
      propertyParams(),
    );
  });

  it('keeps a list sorted through any sequence of inserts (property)', () => {
    fc.assert(
      fc.property(
        fc.array(fc.nat(), { minLength: 1, maxLength: 200 }),
        fc.integer(),
        (slots, seed) => {
          const random = seeded(seed);
          const keys: string[] = [];
          for (const slot of slots) {
            const index = slot % (keys.length + 1);
            keys.splice(index, 0, keyBetween(keys[index - 1] ?? null, keys[index] ?? null, random));
          }
          expect([...keys].sort()).toEqual(keys);
          expect(new Set(keys).size).toBe(keys.length);
        },
      ),
      propertyParams(),
    );
  });

  it('stays short when appending and prepending: what boards do most', () => {
    const random = seeded(7);
    const keys = [keyBetween(null, null, random)];
    for (let i = 0; i < 500; i += 1) keys.push(keyBetween(keys.at(-1) ?? null, null, random));
    for (let i = 0; i < 500; i += 1) keys.unshift(keyBetween(null, keys[0] ?? null, random));
    expect([...keys].sort()).toEqual(keys);
    // About one digit per 15 appends at the same end (D49): 500 each way stays near 40.
    expect(Math.max(...keys.map((key) => key.length))).toBeLessThanOrEqual(50);
  });

  it('gives two people dropping into the same gap different keys', () => {
    const keys = new Set<string>();
    for (let seed = 1; seed <= 200; seed += 1) keys.add(keyBetween('V', 'W', seeded(seed)));
    // Random digits inside the gap: almost all 200 concurrent drops get distinct keys.
    expect(keys.size).toBeGreaterThan(195);
  });
});
