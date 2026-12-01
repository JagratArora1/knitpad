/**
 * Random ids for workspaces and documents. They match `isValidId` (doc-names.ts), so they can go
 * straight into doc names, URLs, file names and SQL keys without escaping.
 */

// Web Crypto is a global in browsers and in Node 24; this package compiles without DOM or Node
// types, so only the one method used here is declared.
declare const crypto: { getRandomValues<T extends Uint8Array>(array: T): T };

/** 64 URL-safe characters, so each random byte maps to one character without bias (byte & 63). */
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-';

/** 21 characters carry 126 random bits, the same as a v4 UUID's 122 plus a little. */
export const DEFAULT_ID_LENGTH = 21;

/** Returns a new random id of `length` characters (8 to 64). */
export function createId(length: number = DEFAULT_ID_LENGTH): string {
  if (!Number.isInteger(length) || length < 8 || length > 64) {
    throw new Error(`id length must be an integer from 8 to 64, got ${String(length)}`);
  }
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  let id = '';
  for (const byte of bytes) id += ALPHABET.charAt(byte & 63);
  return id;
}
