import { describe, expect, it } from 'vitest';
import { isValidId } from './doc-names.ts';
import { createId, DEFAULT_ID_LENGTH } from './ids.ts';

describe('createId', () => {
  it('makes ids that pass isValidId, at the default and at the bounds', () => {
    expect(createId()).toHaveLength(DEFAULT_ID_LENGTH);
    for (const length of [8, DEFAULT_ID_LENGTH, 64]) {
      const id = createId(length);
      expect(id).toHaveLength(length);
      expect(isValidId(id)).toBe(true);
    }
  });

  it('only uses URL-safe characters', () => {
    const id = createId(64);
    expect(encodeURIComponent(id)).toBe(id);
    expect(id).toMatch(/^[A-Za-z0-9_-]+$/);
  });

  it('does not repeat itself', () => {
    const ids = new Set(Array.from({ length: 2000 }, () => createId()));
    expect(ids.size).toBe(2000);
  });

  it('uses all 64 characters of the alphabet', () => {
    const seen = new Set([...Array.from({ length: 200 }, () => createId(64)).join('')]);
    expect(seen.size).toBe(64);
  });

  it('refuses lengths isValidId would reject', () => {
    expect(() => createId(7)).toThrow('id length');
    expect(() => createId(65)).toThrow('id length');
    expect(() => createId(10.5)).toThrow('id length');
  });
});
