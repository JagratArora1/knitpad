/**
 * Fractional-index keys for things that move (board columns and cards, D9, D49). A key is a string
 * of base-62 digits read as a fraction in (0, 1); keys compare with plain string comparison, so
 * putting a card between two others writes one new key and touches nothing else.
 *
 * Keys are chosen at random inside the gap rather than at its midpoint. Two people dropping cards
 * into the same gap at once (offline, say) then almost never get the same key, so a later insert
 * between them still has room. Equal keys remain possible in principle; readers sort by
 * (key, id), so the order is still total and the same everywhere.
 */

/** Digits in ASCII order, so string comparison is numeric comparison. */
export const KEY_DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const BASE = KEY_DIGITS.length;
/** Random digits appended after the key leaves both bounds, so concurrent keys differ. */
const JITTER_DIGITS = 2;
/** How far past the last key an append may land (and before the first key, a prepend). */
const STEP = 2;
/**
 * Keys longer than this are refused as input (a hostile peer could write anything). Appending at
 * the same end adds about one digit per 15 keys (D49), so this allows some 15,000 appends to one
 * column end; re-keying a column would be the remedy if a board ever got there.
 */
export const MAX_KEY_LENGTH = 1024;

const KEY = /^[0-9A-Za-z]*[1-9A-Za-z]$/;

/**
 * Whether `key` is a valid key: base-62 digits, not empty, not ending in `0` (so no two keys
 * stand for the same fraction and there is always room between two keys), at most 1024 long.
 */
export function isValidKey(key: unknown): key is string {
  return typeof key === 'string' && key.length <= MAX_KEY_LENGTH && KEY.test(key);
}

function digit(key: string, index: number): number {
  const char = key[index];
  return char === undefined ? 0 : KEY_DIGITS.indexOf(char);
}

function randomInt(random: () => number, min: number, max: number): number {
  return min + Math.min(max - min, Math.floor(random() * (max - min + 1)));
}

/**
 * A new key strictly between `before` and `after` (`null` means the start or the end of the
 * list). Throws if the bounds are invalid or not in order: the caller sorts and passes neighbours.
 */
export function keyBetween(
  before: string | null,
  after: string | null,
  random: () => number = Math.random,
): string {
  if (before !== null && !isValidKey(before)) throw new Error('invalid lower key');
  if (after !== null && !isValidKey(after)) throw new Error('invalid upper key');
  if (before !== null && after !== null && before >= after) {
    throw new Error('lower key must sort before upper key');
  }
  const lower = before ?? '';
  let key = '';
  // The key so far always equals the lower bound's prefix: it leaves the lower bound only by taking
  // a free digit, and then it is finished. It may also still equal the upper bound's prefix
  // ("tight"), which limits the next digit from above.
  let tightUpper = after !== null;
  for (let index = 0; ; index += 1) {
    const min = digit(lower, index);
    // Exclusive when tight: equal to the upper bound's digit keeps us tight, not past it.
    const max = tightUpper && after !== null ? digit(after, index) : BASE;
    // Free digits leave both bounds behind: above the lower bound's, below the upper's.
    const low = min + 1;
    const high = max - 1;
    if (low <= high) {
      // Appending (no upper bound): a small step above the lower key; prepending: a small step below
      // the upper. That keeps keys short (about one digit per 15 appends, the random digits below
      // included) instead of halving the gap to the end each time. Between two keys: anywhere.
      const [from, to] =
        after === null && before !== null
          ? [low, Math.min(high, low + STEP)]
          : before === null && after !== null
            ? [Math.max(low, high - STEP), high]
            : [low, high];
      key += KEY_DIGITS.charAt(randomInt(random, from, to));
      for (let j = 0; j < JITTER_DIGITS; j += 1) {
        const last = j === JITTER_DIGITS - 1;
        key += KEY_DIGITS.charAt(randomInt(random, last ? 1 : 0, BASE - 1));
      }
      return key;
    }
    // No free digit here: follow the lower bound one digit further. Below a tight upper digit
    // (it is min + 1, as the bounds differ here) the key is now clear of the upper bound; at an
    // equal digit it stays tight; with no upper bound, `min` is 61 (`z`).
    key += KEY_DIGITS.charAt(min);
    if (min !== max) tightUpper = false;
  }
}
