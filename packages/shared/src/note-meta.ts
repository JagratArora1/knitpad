/**
 * A note doc's `meta` map: `{ title, createdAt, schemaVersion }` (docs/ARCHITECTURE.md, Y.Doc
 * layouts). The title is a plain string, last writer wins: titles are short, so a merged title made
 * of two people's keystrokes would be worse than one of them.
 */
import type * as Y from 'yjs';
import { NOTE_FIELDS, SCHEMA_VERSION } from './schema.ts';
import { MAX_TITLE_LENGTH, normaliseTitle } from './workspace-index.ts';

const META_KEYS = {
  title: 'title',
  createdAt: 'createdAt',
  schemaVersion: 'schemaVersion',
} as const;

function metaMap(note: Y.Doc): Y.Map<unknown> {
  return note.getMap<unknown>(NOTE_FIELDS.meta);
}

/** Fills in a note's meta the first time it is opened; existing values are left alone. */
export function ensureNoteMeta(
  note: Y.Doc,
  defaults: { title: string; createdAt: number },
  origin: unknown,
): void {
  const meta = metaMap(note);
  if (meta.has(META_KEYS.createdAt)) return;
  note.transact(() => {
    if (!meta.has(META_KEYS.title)) meta.set(META_KEYS.title, normaliseTitle(defaults.title));
    meta.set(META_KEYS.createdAt, defaults.createdAt);
    meta.set(META_KEYS.schemaVersion, SCHEMA_VERSION);
  }, origin);
}

/** The note's title, or an empty string if it has none. */
export function readNoteTitle(note: Y.Doc): string {
  const title = metaMap(note).get(META_KEYS.title);
  return typeof title === 'string' ? title : '';
}

/**
 * Sets the note's title as typed: not trimmed (a space typed at the end must stay while the user is
 * still typing), only capped at MAX_TITLE_LENGTH. The workspace index stores the trimmed form.
 */
export function setNoteTitle(note: Y.Doc, title: string, origin: unknown): void {
  const next = title.slice(0, MAX_TITLE_LENGTH);
  if (readNoteTitle(note) === next) return;
  note.transact(() => metaMap(note).set(META_KEYS.title, next), origin);
}
