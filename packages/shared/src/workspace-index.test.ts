import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { WORKSPACE_FIELDS } from './schema.ts';
import {
  addDocEntry,
  deleteDocEntry,
  ensureWorkspaceMeta,
  listDocEntries,
  MAX_TITLE_LENGTH,
  readDocEntry,
  readWorkspaceName,
  renameDocEntry,
  restoreDocEntry,
} from './workspace-index.ts';

const LOCAL = 'local';
const A_ID = 'note-aaaa-0001';
const B_ID = 'note-bbbb-0002';

/** Each side sends what the other lacks, as the sync protocol does. */
function exchange(a: Y.Doc, b: Y.Doc): void {
  const toB = Y.encodeStateAsUpdate(a, Y.encodeStateVector(b));
  const toA = Y.encodeStateAsUpdate(b, Y.encodeStateVector(a));
  Y.applyUpdate(b, toB, 'remote');
  Y.applyUpdate(a, toA, 'remote');
}

function replica(clientID: number): Y.Doc {
  const doc = new Y.Doc();
  doc.clientID = clientID;
  return doc;
}

describe('workspace index operations', () => {
  it('adds entries and lists them oldest first, ties broken by id', () => {
    const ws = new Y.Doc();
    addDocEntry(ws, { id: B_ID, kind: 'note', title: 'Second', createdAt: 10 }, LOCAL);
    addDocEntry(ws, { id: A_ID, kind: 'note', title: 'First', createdAt: 10 }, LOCAL);
    addDocEntry(ws, { id: 'board-cccc-03', kind: 'board', title: 'Plan', createdAt: 5 }, LOCAL);
    expect(listDocEntries(ws).map((e) => e.id)).toEqual(['board-cccc-03', A_ID, B_ID]);
    expect(listDocEntries(ws, { kind: 'note' }).map((e) => e.title)).toEqual(['First', 'Second']);
    expect(readDocEntry(ws, A_ID)).toEqual({
      id: A_ID,
      kind: 'note',
      title: 'First',
      createdAt: 10,
      deletedAt: null,
    });
  });

  it('refuses an invalid or duplicate id', () => {
    const ws = new Y.Doc();
    expect(() =>
      addDocEntry(ws, { id: 'x', kind: 'note', title: '', createdAt: 1 }, LOCAL),
    ).toThrow('invalid doc id');
    addDocEntry(ws, { id: A_ID, kind: 'note', title: '', createdAt: 1 }, LOCAL);
    expect(() =>
      addDocEntry(ws, { id: A_ID, kind: 'note', title: '', createdAt: 2 }, LOCAL),
    ).toThrow('already in the index');
  });

  it('renames, trims and caps titles', () => {
    const ws = new Y.Doc();
    addDocEntry(ws, { id: A_ID, kind: 'note', title: '  Draft  ', createdAt: 1 }, LOCAL);
    expect(readDocEntry(ws, A_ID)?.title).toBe('Draft');
    expect(renameDocEntry(ws, A_ID, 'x'.repeat(MAX_TITLE_LENGTH + 50), LOCAL)).toBe(true);
    expect(readDocEntry(ws, A_ID)?.title).toHaveLength(MAX_TITLE_LENGTH);
    expect(renameDocEntry(ws, 'missing-0000', 'Nope', LOCAL)).toBe(false);
  });

  it('soft-deletes and restores, keeping the entry', () => {
    const ws = new Y.Doc();
    addDocEntry(ws, { id: A_ID, kind: 'note', title: 'Gone soon', createdAt: 1 }, LOCAL);
    expect(deleteDocEntry(ws, A_ID, 99, LOCAL)).toBe(true);
    expect(listDocEntries(ws)).toEqual([]);
    expect(listDocEntries(ws, { includeDeleted: true })[0]?.deletedAt).toBe(99);
    expect(restoreDocEntry(ws, A_ID, LOCAL)).toBe(true);
    expect(listDocEntries(ws).map((e) => e.id)).toEqual([A_ID]);
    expect(deleteDocEntry(ws, 'missing-0000', 1, LOCAL)).toBe(false);
  });

  it('marks every change with the given origin', () => {
    const ws = new Y.Doc();
    const origins: unknown[] = [];
    ws.on('update', (_update: Uint8Array, origin: unknown) => origins.push(origin));
    addDocEntry(ws, { id: A_ID, kind: 'note', title: 'T', createdAt: 1 }, LOCAL);
    renameDocEntry(ws, A_ID, 'U', LOCAL);
    deleteDocEntry(ws, A_ID, 2, LOCAL);
    restoreDocEntry(ws, A_ID, LOCAL);
    expect(origins).toEqual([LOCAL, LOCAL, LOCAL, LOCAL]);
  });

  it('skips malformed entries from another replica instead of crashing', () => {
    const ws = new Y.Doc();
    const docs = ws.getMap<unknown>(WORKSPACE_FIELDS.docs);
    docs.set('broken-0001', 'not a map');
    const bad = new Y.Map<unknown>();
    bad.set('kind', 'spreadsheet');
    bad.set('createdAt', 1);
    docs.set('broken-0002', bad);
    addDocEntry(ws, { id: A_ID, kind: 'note', title: 'Fine', createdAt: 3 }, LOCAL);
    expect(listDocEntries(ws).map((e) => e.id)).toEqual([A_ID]);
  });
});

describe('workspace index convergence', () => {
  it('keeps notes created concurrently on two devices', () => {
    const a = replica(1);
    const b = replica(2);
    addDocEntry(a, { id: A_ID, kind: 'note', title: 'From A', createdAt: 1 }, LOCAL);
    addDocEntry(b, { id: B_ID, kind: 'note', title: 'From B', createdAt: 2 }, LOCAL);
    exchange(a, b);
    expect(listDocEntries(a)).toEqual(listDocEntries(b));
    expect(listDocEntries(a).map((e) => e.title)).toEqual(['From A', 'From B']);
  });

  it('keeps both a rename and a delete made concurrently', () => {
    const a = replica(1);
    const b = replica(2);
    addDocEntry(a, { id: A_ID, kind: 'note', title: 'Old', createdAt: 1 }, LOCAL);
    exchange(a, b);
    renameDocEntry(a, A_ID, 'New', LOCAL);
    deleteDocEntry(b, A_ID, 50, LOCAL);
    exchange(a, b);
    const entry = { id: A_ID, kind: 'note', title: 'New', createdAt: 1, deletedAt: 50 };
    expect(readDocEntry(a, A_ID)).toEqual(entry);
    expect(readDocEntry(b, A_ID)).toEqual(entry);
  });

  it('settles concurrent renames on one title on every replica', () => {
    const a = replica(1);
    const b = replica(2);
    const c = replica(3);
    addDocEntry(a, { id: A_ID, kind: 'note', title: 'Start', createdAt: 1 }, LOCAL);
    exchange(a, b);
    exchange(a, c);
    renameDocEntry(a, A_ID, 'Alpha', LOCAL);
    renameDocEntry(b, A_ID, 'Bravo', LOCAL);
    renameDocEntry(c, A_ID, 'Charlie', LOCAL);
    exchange(a, b);
    exchange(b, c);
    exchange(a, c);
    const titles = [a, b, c].map((doc) => readDocEntry(doc, A_ID)?.title);
    expect(new Set(titles).size).toBe(1);
    expect(['Alpha', 'Bravo', 'Charlie']).toContain(titles[0]);
  });
});

describe('workspace meta', () => {
  it('is set once, on first open', () => {
    const ws = new Y.Doc();
    expect(readWorkspaceName(ws)).toBe('');
    ensureWorkspaceMeta(ws, { name: 'My notes', createdAt: 1 }, LOCAL);
    ensureWorkspaceMeta(ws, { name: 'Other', createdAt: 2 }, LOCAL);
    expect(readWorkspaceName(ws)).toBe('My notes');
    expect(ws.getMap(WORKSPACE_FIELDS.meta).get('createdAt')).toBe(1);
  });
});
