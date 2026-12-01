/**
 * The workspace index document: which notes and boards a workspace has, with the titles the sidebar
 * shows. Layout (docs/ARCHITECTURE.md, Y.Doc layouts):
 *
 *   docs: Y.Map<docId, Y.Map{ kind, title, createdAt, deleted? }>
 *
 * Each entry is its own Y.Map, so a rename on one device and a delete on another both survive the
 * merge (they write different keys). Deleting is soft: `deleted` holds the time, and the entry and
 * the note's own doc stay, so a delete can be undone and an offline edit to a deleted note isn't lost.
 */
import * as Y from 'yjs';
import { isValidId } from './doc-names.ts';
import { WORKSPACE_FIELDS } from './schema.ts';

/** Kinds that the index lists (the workspace doc itself is not an entry). */
export const INDEX_KINDS = ['note', 'board'] as const;
export type IndexKind = (typeof INDEX_KINDS)[number];

/** Longest title kept; longer titles are cut, so one huge paste can't bloat every replica's index. */
export const MAX_TITLE_LENGTH = 200;

/** A plain-data view of one index entry, as the UI reads it. */
export interface DocEntry {
  id: string;
  kind: IndexKind;
  title: string;
  createdAt: number;
  /** Time of the soft delete, or null if the entry is live. */
  deletedAt: number | null;
}

const ENTRY_KEYS = {
  kind: 'kind',
  title: 'title',
  createdAt: 'createdAt',
  deleted: 'deleted',
} as const;

type EntryValue = string | number;

function docsMap(workspace: Y.Doc): Y.Map<Y.Map<EntryValue>> {
  return workspace.getMap<Y.Map<EntryValue>>(WORKSPACE_FIELDS.docs);
}

/** Trims whitespace and caps the length. An empty result is allowed (the UI shows "Untitled"). */
export function normaliseTitle(title: string): string {
  return title.trim().slice(0, MAX_TITLE_LENGTH);
}

function isIndexKind(value: unknown): value is IndexKind {
  return typeof value === 'string' && (INDEX_KINDS as readonly string[]).includes(value);
}

/** Adds an entry. Throws on an invalid or existing id, because the caller generated it. */
export function addDocEntry(
  workspace: Y.Doc,
  entry: { id: string; kind: IndexKind; title: string; createdAt: number },
  origin: unknown,
): void {
  if (!isValidId(entry.id)) throw new Error(`invalid doc id: ${JSON.stringify(entry.id)}`);
  const docs = docsMap(workspace);
  if (docs.has(entry.id)) throw new Error(`doc ${entry.id} is already in the index`);
  workspace.transact(() => {
    const map = new Y.Map<EntryValue>();
    map.set(ENTRY_KEYS.kind, entry.kind);
    map.set(ENTRY_KEYS.title, normaliseTitle(entry.title));
    map.set(ENTRY_KEYS.createdAt, entry.createdAt);
    docs.set(entry.id, map);
  }, origin);
}

/** Sets an entry's title. Returns false if there is no such entry. */
export function renameDocEntry(
  workspace: Y.Doc,
  id: string,
  title: string,
  origin: unknown,
): boolean {
  const map = docsMap(workspace).get(id);
  if (map === undefined) return false;
  const next = normaliseTitle(title);
  if (map.get(ENTRY_KEYS.title) === next) return true;
  workspace.transact(() => map.set(ENTRY_KEYS.title, next), origin);
  return true;
}

/** Soft-deletes an entry at `deletedAt`. Returns false if there is no such entry. */
export function deleteDocEntry(
  workspace: Y.Doc,
  id: string,
  deletedAt: number,
  origin: unknown,
): boolean {
  const map = docsMap(workspace).get(id);
  if (map === undefined) return false;
  workspace.transact(() => map.set(ENTRY_KEYS.deleted, deletedAt), origin);
  return true;
}

/** Undoes a soft delete. Returns false if there is no such entry. */
export function restoreDocEntry(workspace: Y.Doc, id: string, origin: unknown): boolean {
  const map = docsMap(workspace).get(id);
  if (map === undefined) return false;
  if (map.has(ENTRY_KEYS.deleted)) {
    workspace.transact(() => map.delete(ENTRY_KEYS.deleted), origin);
  }
  return true;
}

/** Reads one entry, or null if it is missing or malformed (data from another replica is untrusted). */
export function readDocEntry(workspace: Y.Doc, id: string): DocEntry | null {
  const map = docsMap(workspace).get(id);
  if (!(map instanceof Y.Map)) return null;
  const kind = map.get(ENTRY_KEYS.kind);
  const title = map.get(ENTRY_KEYS.title);
  const createdAt = map.get(ENTRY_KEYS.createdAt);
  const deleted = map.get(ENTRY_KEYS.deleted);
  if (!isIndexKind(kind) || typeof createdAt !== 'number') return null;
  return {
    id,
    kind,
    title: typeof title === 'string' ? title : '',
    createdAt,
    deletedAt: typeof deleted === 'number' ? deleted : null,
  };
}

/**
 * Lists the entries, oldest first (ties broken by id, so every replica shows the same order).
 * Derived on every read; nothing derived is stored in the doc.
 */
export function listDocEntries(
  workspace: Y.Doc,
  options: { includeDeleted?: boolean; kind?: IndexKind } = {},
): DocEntry[] {
  const entries: DocEntry[] = [];
  for (const id of docsMap(workspace).keys()) {
    const entry = readDocEntry(workspace, id);
    if (entry === null) continue;
    if (entry.deletedAt !== null && options.includeDeleted !== true) continue;
    if (options.kind !== undefined && entry.kind !== options.kind) continue;
    entries.push(entry);
  }
  return entries.sort(
    (a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
}

const META_KEYS = { name: 'name', createdAt: 'createdAt' } as const;

/**
 * Gives a workspace its name and creation time the first time it is opened. Does nothing if they
 * are already set (by this device earlier, or by another device: the merge keeps one of each).
 */
export function ensureWorkspaceMeta(
  workspace: Y.Doc,
  defaults: { name: string; createdAt: number },
  origin: unknown,
): void {
  const meta = workspace.getMap<unknown>(WORKSPACE_FIELDS.meta);
  if (meta.has(META_KEYS.createdAt)) return;
  workspace.transact(() => {
    meta.set(META_KEYS.name, normaliseTitle(defaults.name));
    meta.set(META_KEYS.createdAt, defaults.createdAt);
  }, origin);
}

/** The workspace's name, or an empty string if it has none yet. */
export function readWorkspaceName(workspace: Y.Doc): string {
  const name = workspace.getMap<unknown>(WORKSPACE_FIELDS.meta).get(META_KEYS.name);
  return typeof name === 'string' ? name : '';
}
