import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { createBoardUndoManager } from './board-undo.ts';
import {
  addCard,
  addColumn,
  deleteCard,
  deleteColumn,
  editCard,
  ensureBoardMeta,
  moveCard,
  readBoard,
  renameColumn,
} from './board.ts';
import { BOARD_FIELDS } from './schema.ts';

const LOCAL = 'local';
const SETUP = 'setup';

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

/** Column titles with their card titles, in order (recovered cards marked with a `*`). */
function layout(doc: Y.Doc): Record<string, string[]> {
  return Object.fromEntries(
    readBoard(doc).columns.map((column) => [
      column.title,
      column.cards.map((card) => (card.recovered ? `*${card.title}` : card.title)),
    ]),
  );
}

/**
 * Replica A (with the undo manager) and replica B of a board with To do (a, b), Doing (c) and
 * Done, made untracked. The client ids decide which of two concurrent writes wins (the higher).
 */
function board(clients: { a: number; b: number } = { a: 1, b: 2 }) {
  const a = replica(clients.a);
  const b = replica(clients.b);
  addColumn(a, { id: 'col-todo', title: 'To do' }, SETUP);
  addColumn(a, { id: 'col-doing', title: 'Doing' }, SETUP);
  addColumn(a, { id: 'col-done', title: 'Done' }, SETUP);
  addCard(a, { id: 'card-aaaa', columnId: 'col-todo', title: 'a' }, SETUP);
  addCard(a, { id: 'card-bbbb', columnId: 'col-todo', title: 'b' }, SETUP);
  addCard(a, { id: 'card-cccc', columnId: 'col-doing', title: 'c' }, SETUP);
  exchange(a, b);
  const undo = createBoardUndoManager(a, LOCAL);
  return { a, b, undo };
}

const START = { 'To do': ['a', 'b'], Doing: ['c'], Done: [] };

describe('board undo', () => {
  it.each([
    ['adding a column', (doc: Y.Doc) => addColumn(doc, { id: 'col-later', title: 'Later' }, LOCAL)],
    ['renaming a column', (doc: Y.Doc) => renameColumn(doc, 'col-doing', 'Busy', LOCAL)],
    ['deleting a column and its cards', (doc: Y.Doc) => deleteColumn(doc, 'col-doing', LOCAL)],
    [
      'adding a card',
      (doc: Y.Doc) => addCard(doc, { id: 'card-new0', columnId: 'col-done', title: 'n' }, LOCAL),
    ],
    ['editing a card', (doc: Y.Doc) => editCard(doc, 'card-bbbb', { title: 'b2' }, LOCAL)],
    ['deleting a card', (doc: Y.Doc) => deleteCard(doc, 'card-aaaa', LOCAL)],
    [
      'moving a card',
      (doc: Y.Doc) => moveCard(doc, 'card-aaaa', { columnId: 'col-done', index: 0 }, LOCAL),
    ],
    [
      'reordering a card',
      (doc: Y.Doc) => moveCard(doc, 'card-bbbb', { columnId: 'col-todo', index: 0 }, LOCAL),
    ],
  ])('undoes and redoes %s', (_, change) => {
    const { a, undo } = board();
    change(a);
    const changed = layout(a);
    expect(changed).not.toEqual(START);
    undo.undo();
    expect(layout(a)).toEqual(START);
    undo.redo();
    expect(layout(a)).toEqual(changed);
  });

  it('undoes several steps in reverse order', () => {
    const { a, undo } = board();
    moveCard(a, 'card-aaaa', { columnId: 'col-done', index: 0 }, LOCAL);
    editCard(a, 'card-aaaa', { title: 'a2' }, LOCAL);
    undo.undo();
    expect(layout(a)).toEqual({ 'To do': ['b'], Doing: ['c'], Done: ['a'] });
    undo.undo();
    expect(layout(a)).toEqual(START);
  });

  it('records nothing that came from another replica, or with another origin', () => {
    const { a, b, undo } = board();
    addCard(b, { id: 'card-xxxx', columnId: 'col-done', title: 'x' }, LOCAL);
    exchange(a, b);
    addCard(a, { id: 'card-yyyy', columnId: 'col-done', title: 'y' }, SETUP);
    expect(undo.canUndo()).toBe(false);
  });

  it('leaves the board meta alone', () => {
    const { a, undo } = board();
    ensureBoardMeta(a, { createdAt: 5 }, LOCAL);
    expect(undo.canUndo()).toBe(false);
    expect(a.getMap(BOARD_FIELDS.meta).get('createdAt')).toBe(5);
  });

  it('makes every change its own step by default, or merges quick ones if asked', () => {
    const { a, undo } = board();
    editCard(a, 'card-aaaa', { title: 'a1' }, LOCAL);
    editCard(a, 'card-aaaa', { title: 'a2' }, LOCAL);
    undo.undo();
    expect(layout(a)['To do']).toEqual(['a1', 'b']);

    const merging = createBoardUndoManager(a, LOCAL, { captureTimeout: 60_000 });
    editCard(a, 'card-aaaa', { title: 'a3' }, LOCAL);
    editCard(a, 'card-aaaa', { title: 'a4' }, LOCAL);
    merging.undo();
    expect(layout(a)['To do']).toEqual(['a1', 'b']);
  });

  it('clears both stacks on demand', () => {
    const { a, undo } = board();
    editCard(a, 'card-aaaa', { title: 'a1' }, LOCAL);
    editCard(a, 'card-aaaa', { title: 'a2' }, LOCAL);
    undo.undo();
    undo.clear();
    expect(undo.canUndo()).toBe(false);
    expect(undo.canRedo()).toBe(false);
    expect(layout(a)['To do']).toEqual(['a1', 'b']);
  });
});

describe('board undo with two replicas (convergence)', () => {
  it('concurrent adds: undo removes only this replica’s card, everywhere', () => {
    const { a, b, undo } = board();
    addCard(a, { id: 'card-yyyy', columnId: 'col-done', title: 'mine' }, LOCAL);
    addCard(b, { id: 'card-xxxx', columnId: 'col-done', title: 'theirs' }, LOCAL);
    exchange(a, b);
    undo.undo();
    exchange(a, b);
    expect(layout(a).Done).toEqual(['theirs']);
    expect(layout(b)).toEqual(layout(a));
  });

  it('undoing a move keeps a rename made at the same time on another replica', () => {
    const { a, b, undo } = board();
    moveCard(a, 'card-aaaa', { columnId: 'col-done', index: 0 }, LOCAL);
    editCard(b, 'card-aaaa', { title: 'renamed' }, LOCAL);
    exchange(a, b);
    undo.undo();
    exchange(a, b);
    expect(layout(a)).toEqual({ 'To do': ['renamed', 'b'], Doing: ['c'], Done: [] });
    expect(layout(b)).toEqual(layout(a));
  });

  it('puts a card back even if someone moved it since: undo is a write, and the last write wins', () => {
    const { a, b, undo } = board();
    moveCard(a, 'card-aaaa', { columnId: 'col-doing', index: 0 }, LOCAL);
    exchange(a, b);
    moveCard(b, 'card-aaaa', { columnId: 'col-done', index: 0 }, LOCAL);
    exchange(a, b);
    undo.undo();
    exchange(a, b);
    expect(layout(a)).toEqual(START);
    expect(layout(b)).toEqual(layout(a));
  });

  // With Yjs's default (`ignoreRemoteMapChanges: false`), undoing the move that won empties the
  // card's columnId and position on both replicas, and the card disappears (D53).
  it.each([
    ['this replica’s move won', { a: 2, b: 1 }, 'Doing'],
    ['the other replica’s move won', { a: 1, b: 2 }, 'Done'],
  ] as const)('concurrent moves of one card (%s): undo puts it back', (_, clients, column) => {
    const { a, b, undo } = board(clients);
    moveCard(a, 'card-aaaa', { columnId: 'col-doing', index: 0 }, LOCAL);
    moveCard(b, 'card-aaaa', { columnId: 'col-done', index: 0 }, LOCAL);
    exchange(a, b);
    expect(layout(a)[column]).toContain('a');
    undo.undo();
    exchange(a, b);
    expect(layout(a)).toEqual(START);
    expect(layout(b)).toEqual(layout(a));
  });

  it('concurrent renames of one card, this replica’s won: undo restores the title', () => {
    const { a, b, undo } = board({ a: 2, b: 1 });
    editCard(a, 'card-aaaa', { title: 'mine' }, LOCAL);
    editCard(b, 'card-aaaa', { title: 'theirs' }, LOCAL);
    exchange(a, b);
    undo.undo();
    exchange(a, b);
    expect(layout(a)).toEqual(START);
    expect(layout(b)).toEqual(layout(a));
  });

  it('redo after someone moved the card meanwhile moves it again', () => {
    const { a, b, undo } = board({ a: 2, b: 1 });
    moveCard(a, 'card-aaaa', { columnId: 'col-doing', index: 0 }, LOCAL);
    exchange(a, b);
    undo.undo(); // back in To do on A …
    moveCard(b, 'card-aaaa', { columnId: 'col-done', index: 0 }, LOCAL); // … while B moves it on
    exchange(a, b);
    undo.redo();
    exchange(a, b);
    expect(layout(a)).toEqual({ 'To do': ['b'], Doing: ['a', 'c'], Done: [] });
    expect(layout(b)).toEqual(layout(a));
  });

  // With Yjs's default, the card comes back with its title only (no column or position), so it
  // can't be shown (D53).
  it('undoing a card delete brings the whole card back, even after someone moved it meanwhile', () => {
    const { a, b, undo } = board();
    deleteCard(a, 'card-aaaa', LOCAL);
    moveCard(b, 'card-aaaa', { columnId: 'col-done', index: 0 }, LOCAL);
    // B's move reaches A before B hears of the delete, as when B sends it right away. (The other
    // way round, B's copy of its move is already garbage-collected when it sends it.)
    exchange(b, a);
    expect(layout(a)).toEqual({ 'To do': ['b'], Doing: ['c'], Done: [] });
    undo.undo();
    exchange(a, b);
    expect(layout(a)).toEqual(START);
    expect(layout(b)).toEqual(layout(a));
  });

  it('undoing a column delete brings back its cards and a card added to it meanwhile', () => {
    const { a, b, undo } = board();
    deleteColumn(a, 'col-doing', LOCAL);
    addCard(b, { id: 'card-xxxx', columnId: 'col-doing', title: 'x' }, LOCAL);
    exchange(a, b);
    // The card B added survives the delete, shown as recovered in the first column.
    expect(layout(a)).toEqual({ 'To do': ['*x', 'a', 'b'], Done: [] });
    undo.undo();
    exchange(a, b);
    expect(layout(a)).toEqual({ 'To do': ['a', 'b'], Doing: ['c', 'x'], Done: [] });
    expect(layout(b)).toEqual(layout(a));
  });

  // Found by the property test: with Yjs's own `clear`, the last undo throws inside Yjs
  // ("Cannot read properties of undefined"), whichever way `ignoreRemoteMapChanges` is set (D53).
  it('undoes an old step whose card was brought back, changed, and then deleted elsewhere', () => {
    const { a, b, undo } = board();
    const both = (): void => exchange(a, b);
    moveCard(a, 'card-bbbb', { columnId: 'col-todo', index: 0 }, LOCAL); // step 1
    both();
    deleteCard(a, 'card-bbbb', LOCAL);
    both();
    undo.undo(); // b is back, as a new copy that Yjs keeps for the steps that refer to it
    moveCard(a, 'card-bbbb', { columnId: 'col-todo', index: 0 }, LOCAL);
    both();
    undo.undo(); // a redo step for this move
    moveCard(a, 'card-bbbb', { columnId: 'col-todo', index: 0 }, LOCAL); // clears the redo step
    deleteCard(b, 'card-bbbb', LOCAL);
    both();
    expect(() => undo.undo()).not.toThrow(); // reaches step 1, about the deleted copy
    both();
    expect(layout(a)['To do']).toEqual(['a']);
    expect(layout(b)).toEqual(layout(a));
  });

  it('a card deleted on another replica stays deleted when this replica undoes its edit', () => {
    const { a, b, undo } = board();
    editCard(a, 'card-aaaa', { title: 'a2' }, LOCAL);
    deleteCard(b, 'card-aaaa', LOCAL);
    exchange(a, b);
    undo.undo();
    exchange(a, b);
    expect(layout(a)['To do']).toEqual(['b']);
    expect(layout(b)).toEqual(layout(a));
  });
});
