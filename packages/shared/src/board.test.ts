import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import {
  addCard,
  addColumn,
  deleteCard,
  deleteColumn,
  editCard,
  ensureBoardMeta,
  MAX_BOARD_TITLE_LENGTH,
  moveCard,
  readBoard,
  renameColumn,
} from './board.ts';
import { BOARD_FIELDS, SCHEMA_VERSION } from './schema.ts';

const LOCAL = 'local';

function replica(clientID: number): Y.Doc {
  const doc = new Y.Doc();
  doc.clientID = clientID;
  return doc;
}

/** Brings docs to the same state, as the sync protocol would. */
function exchange(...docs: Y.Doc[]): void {
  for (const a of docs) {
    for (const b of docs) {
      if (a !== b) Y.applyUpdate(b, Y.encodeStateAsUpdate(a, Y.encodeStateVector(b)), 'remote');
    }
  }
}

/** Column titles with their card titles, in order. */
function layout(doc: Y.Doc): Record<string, string[]> {
  return Object.fromEntries(
    readBoard(doc).columns.map((column) => [column.title, column.cards.map((card) => card.title)]),
  );
}

/** A board with columns To do, Doing, Done and cards a, b, c in To do. */
function starter(doc: Y.Doc = replica(1)): Y.Doc {
  addColumn(doc, { id: 'col-todo', title: 'To do' }, LOCAL);
  addColumn(doc, { id: 'col-doing', title: 'Doing' }, LOCAL);
  addColumn(doc, { id: 'col-done-', title: 'Done' }, LOCAL);
  for (const title of ['a', 'b', 'c']) {
    addCard(doc, { id: `card-${title}000`, columnId: 'col-todo', title }, LOCAL);
  }
  return doc;
}

describe('board operations', () => {
  it('adds columns and cards in order, and reads them back', () => {
    const doc = starter();
    expect(layout(doc)).toEqual({ 'To do': ['a', 'b', 'c'], Doing: [], Done: [] });
    const first = readBoard(doc).columns[0]?.cards[0];
    expect(first).toMatchObject({ id: 'card-a000', columnId: 'col-todo', recovered: false });
  });

  it('records the board meta once', () => {
    const doc = replica(1);
    ensureBoardMeta(doc, { createdAt: 5 }, LOCAL);
    ensureBoardMeta(doc, { createdAt: 9 }, LOCAL);
    expect(doc.getMap(BOARD_FIELDS.meta).toJSON()).toEqual({
      createdAt: 5,
      schemaVersion: SCHEMA_VERSION,
    });
  });

  it('refuses bad or duplicate ids, and cards for a missing column', () => {
    const doc = starter();
    expect(() => addColumn(doc, { id: 'bad id', title: 'x' }, LOCAL)).toThrow('invalid column id');
    expect(() => addColumn(doc, { id: 'col-todo', title: 'x' }, LOCAL)).toThrow('already exists');
    expect(() =>
      addCard(doc, { id: 'card-a000', columnId: 'col-todo', title: 'x' }, LOCAL),
    ).toThrow('already exists');
    expect(() =>
      addCard(doc, { id: 'card-z000', columnId: 'col-none', title: 'x' }, LOCAL),
    ).toThrow('no column');
  });

  it('renames, edits and deletes, trimming and capping titles', () => {
    const doc = starter();
    expect(renameColumn(doc, 'col-done-', '  Shipped  ', LOCAL)).toBe(true);
    expect(editCard(doc, 'card-b000', { title: 'x'.repeat(900) }, LOCAL)).toBe(true);
    expect(deleteCard(doc, 'card-c000', LOCAL)).toBe(true);
    const view = layout(doc);
    expect(Object.keys(view)).toEqual(['To do', 'Doing', 'Shipped']);
    expect(view['To do']).toEqual(['a', 'x'.repeat(MAX_BOARD_TITLE_LENGTH)]);
    expect(renameColumn(doc, 'col-none', 'x', LOCAL)).toBe(false);
    expect(editCard(doc, 'card-none', { title: 'x' }, LOCAL)).toBe(false);
    expect(deleteCard(doc, 'card-none', LOCAL)).toBe(false);
  });

  it('deletes a column with its cards', () => {
    const doc = starter();
    expect(deleteColumn(doc, 'col-todo', LOCAL)).toBe(true);
    expect(layout(doc)).toEqual({ Doing: [], Done: [] });
    expect(doc.getMap(BOARD_FIELDS.cards).size).toBe(0);
    expect(deleteColumn(doc, 'col-todo', LOCAL)).toBe(false);
  });

  it('moves cards within a column and between columns, clamping the slot', () => {
    const doc = starter();
    expect(moveCard(doc, 'card-c000', { columnId: 'col-todo', index: 0 }, LOCAL)).toBe(true);
    expect(layout(doc)['To do']).toEqual(['c', 'a', 'b']);
    expect(moveCard(doc, 'card-c000', { columnId: 'col-todo', index: 1 }, LOCAL)).toBe(true);
    expect(layout(doc)['To do']).toEqual(['a', 'c', 'b']);
    moveCard(doc, 'card-a000', { columnId: 'col-done-', index: 99 }, LOCAL);
    moveCard(doc, 'card-b000', { columnId: 'col-done-', index: -3 }, LOCAL);
    expect(layout(doc)).toEqual({ 'To do': ['c'], Doing: [], Done: ['b', 'a'] });
    expect(moveCard(doc, 'card-none', { columnId: 'col-done-', index: 0 }, LOCAL)).toBe(false);
    expect(moveCard(doc, 'card-c000', { columnId: 'col-none', index: 0 }, LOCAL)).toBe(false);
  });

  it('writes a move as one transaction with the given origin', () => {
    const doc = starter();
    const origins: unknown[] = [];
    doc.on('afterTransaction', (tx: Y.Transaction) => origins.push(tx.origin));
    moveCard(doc, 'card-a000', { columnId: 'col-doing', index: 0 }, 'me');
    expect(origins).toEqual(['me']);
  });

  it('skips malformed entries written by another replica', () => {
    const doc = starter();
    const cards = doc.getMap<unknown>(BOARD_FIELDS.cards);
    const columns = doc.getMap<unknown>(BOARD_FIELDS.columns);
    doc.transact(() => {
      cards.set('not-a-map-card', 'oops');
      const noPosition = new Y.Map<unknown>();
      noPosition.set('columnId', 'col-todo');
      cards.set('card-nopos0', noPosition);
      const badId = new Y.Map<unknown>();
      badId.set('position', 'V');
      columns.set('bad id!', badId);
      const numberTitle = new Y.Map<unknown>();
      // Far past any generated key, so it sorts last.
      numberTitle.set('position', 'zzzzzzzzzzzz');
      numberTitle.set('title', 42);
      columns.set('col-numbr', numberTitle);
    });
    expect(layout(doc)).toEqual({ 'To do': ['a', 'b', 'c'], Doing: [], Done: [], '': [] });
  });
});

describe('board convergence (two and three replicas)', () => {
  it('a card moved to two columns at once ends in exactly one, the same everywhere', () => {
    const alice = starter(replica(1));
    const bob = replica(2);
    exchange(alice, bob);
    moveCard(alice, 'card-a000', { columnId: 'col-doing', index: 0 }, LOCAL);
    moveCard(bob, 'card-a000', { columnId: 'col-done-', index: 0 }, LOCAL);
    exchange(alice, bob);
    expect(layout(alice)).toEqual(layout(bob));
    const places = readBoard(alice).columns.filter((column) =>
      column.cards.some((card) => card.id === 'card-a000'),
    );
    expect(places).toHaveLength(1);
  });

  it('cards added into the same gap at once are both kept, in the same order', () => {
    const [a, b, c] = [starter(replica(1)), replica(2), replica(3)];
    exchange(a, b, c);
    addCard(a, { id: 'card-from-a', columnId: 'col-doing', title: 'from a' }, LOCAL);
    addCard(b, { id: 'card-from-b', columnId: 'col-doing', title: 'from b' }, LOCAL);
    moveCard(c, 'card-b000', { columnId: 'col-doing', index: 0 }, LOCAL);
    exchange(a, b, c);
    expect(layout(a)).toEqual(layout(b));
    expect(layout(b)).toEqual(layout(c));
    expect([...(layout(a)['Doing'] ?? [])].sort()).toEqual(['b', 'from a', 'from b']);
  });

  it('a card moved into a column deleted at the same time is recovered, not lost', () => {
    const alice = starter(replica(1));
    const bob = replica(2);
    exchange(alice, bob);
    moveCard(alice, 'card-a000', { columnId: 'col-doing', index: 0 }, LOCAL);
    deleteColumn(bob, 'col-doing', LOCAL);
    exchange(alice, bob);
    expect(readBoard(alice)).toEqual(readBoard(bob));
    const first = readBoard(bob).columns[0];
    expect(first?.title).toBe('To do');
    expect(first?.cards[0]).toMatchObject({ id: 'card-a000', recovered: true });
    // Moving it again puts it back in a real column.
    moveCard(bob, 'card-a000', { columnId: 'col-done-', index: 0 }, LOCAL);
    expect(readBoard(bob).columns.find((c) => c.title === 'Done')?.cards[0]).toMatchObject({
      id: 'card-a000',
      recovered: false,
    });
  });

  it('keeps recovered cards when the board has no columns left', () => {
    const alice = starter(replica(1));
    const bob = replica(2);
    exchange(alice, bob);
    // Bob hasn't seen this card, so deleting the columns doesn't delete it.
    addCard(alice, { id: 'card-new0', columnId: 'col-doing', title: 'new' }, LOCAL);
    for (const id of ['col-todo', 'col-doing', 'col-done-']) deleteColumn(bob, id, LOCAL);
    exchange(alice, bob);
    expect(readBoard(alice)).toEqual(readBoard(bob));
    expect(readBoard(bob)).toEqual({
      columns: [],
      strays: [expect.objectContaining({ id: 'card-new0', recovered: true })],
    });
  });

  it('a card deleted on one replica and edited on another stays deleted', () => {
    const alice = starter(replica(1));
    const bob = replica(2);
    exchange(alice, bob);
    deleteCard(alice, 'card-b000', LOCAL);
    editCard(bob, 'card-b000', { title: 'renamed' }, LOCAL);
    exchange(alice, bob);
    expect(layout(alice)).toEqual(layout(bob));
    expect(layout(alice)['To do']).toEqual(['a', 'c']);
  });
});
