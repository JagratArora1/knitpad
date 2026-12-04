import { localUserId } from './dev-token.ts';

/** Who this browser is to other people in a note: the account when signed in (M4), else local. */
export interface Identity {
  id: string;
  name: string;
  /** A caret and avatar colour; each is legible with white text and on both themes. */
  color: string;
}

export const IDENTITY_KEY = 'knitpad:identity';

const ADJECTIVES = [
  'Amber',
  'Cobalt',
  'Coral',
  'Jade',
  'Plum',
  'Saffron',
  'Slate',
  'Teal',
] as const;
const ANIMALS = ['Otter', 'Heron', 'Fox', 'Lynx', 'Wren', 'Badger', 'Finch', 'Hare'] as const;

/** Mid-tone colours with at least 4.5:1 contrast against white text. */
export const PRESENCE_COLORS = [
  '#b45309',
  '#1d4ed8',
  '#be123c',
  '#047857',
  '#7e22ce',
  '#0e7490',
  '#c2410c',
  '#4d7c0f',
] as const;

function pick<T>(items: readonly T[], seed: number): T {
  const item = items[seed % items.length];
  if (item === undefined) throw new Error('empty list');
  return item;
}

/** A random friendly identity, e.g. "Jade Heron" in teal. */
export function randomIdentity(id: string, random: () => number = Math.random): Identity {
  const n = (max: number) => Math.floor(random() * max);
  return {
    id,
    name: `${pick(ADJECTIVES, n(ADJECTIVES.length))} ${pick(ANIMALS, n(ANIMALS.length))}`,
    color: pick(PRESENCE_COLORS, n(PRESENCE_COLORS.length)),
  };
}

/** A signed-in person: their account's id and name, and a colour that always follows the id. */
export function accountIdentity(user: { id: string; name: string }): Identity {
  let hash = 0;
  for (let i = 0; i < user.id.length; i += 1) hash = (hash * 31 + user.id.charCodeAt(i)) >>> 0;
  return { id: user.id, name: user.name.slice(0, 80), color: pick(PRESENCE_COLORS, hash) };
}

function isIdentity(value: unknown): value is Identity {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v['id'] === 'string' &&
    typeof v['name'] === 'string' &&
    v['name'].length <= 80 &&
    typeof v['color'] === 'string' &&
    (PRESENCE_COLORS as readonly string[]).includes(v['color'])
  );
}

/** This browser's identity, created once and remembered in localStorage. */
export function localIdentity(storage: Storage | null = safeLocalStorage()): Identity {
  try {
    const saved: unknown = JSON.parse(storage?.getItem(IDENTITY_KEY) ?? 'null');
    if (isIdentity(saved)) return saved;
  } catch {
    // Unreadable or blocked storage: make a fresh identity.
  }
  const identity = randomIdentity(localUserId(storage));
  try {
    storage?.setItem(IDENTITY_KEY, JSON.stringify(identity));
  } catch {
    // Storage blocked: the identity lasts this session.
  }
  return identity;
}

function safeLocalStorage(): Storage | null {
  try {
    return globalThis.localStorage;
  } catch {
    return null;
  }
}
