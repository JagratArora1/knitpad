import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { restoreBoard } from './board-restore.ts';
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

function exchange(...docs: Y.Doc[]): void {
  for (const a of docs) {
    for (const b of docs) {
      if (a !== b) Y.applyUpdate(b, Y.encodeStateAsUpdate(a, Y.encodeStateVector(b)), 'remote');
    }
  }
}

/** A version of `doc` as it is now, read back as the history panel would. */
function versionOf(doc: Y.Doc): Y.Doc {
  const version = new Y.Doc();
  Y.applyUpdate(version, Y.encodeStateAsUpdate(doc));
  return version;
}

function layout(doc: Y.Doc): Record<string, string[]> {
  return Object.fromEntries(
    readBoard(doc).columns.map((column) => [column.title, column.cards.map((card) => card.title)]),
  );
}

/** A board with To do (a, b) and Doing (c), synced to a second replica. */
function board() {
  const a = replica(1);
  const b = replica(2);
  addColumn(a, { id: 'col-todo', title: 'To do' }, SETUP);
  addColumn(a, { id: 'col-doing', title: 'Doing' }, SETUP);
  addCard(a, { id: 'card-aaaa', columnId: 'col-todo', title: 'a' }, SETUP);
  addCard(a, { id: 'card-bbbb', columnId: 'col-todo', title: 'b' }, SETUP);
  addCard(a, { id: 'card-cccc', columnId: 'col-doing', title: 'c' }, SETUP);
  exchange(a, b);
  return { a, b };
}

describe('restoreBoard', () => {
  it('brings the board back exactly as the version had it', () => {
    const { a } = board();
    const version = versionOf(a);

    addColumn(a, { id: 'col-done', title: 'Done' }, LOCAL);
    moveCard(a, 'card-aaaa', { columnId: 'col-done', index: 0 }, LOCAL);
    editCard(a, 'card-bbbb', { title: 'b, renamed' }, LOCAL);
    deleteCard(a, 'card-cccc', LOCAL);
    addCard(a, { id: 'card-dddd', columnId: 'col-todo', title: 'd' }, LOCAL);
    renameColumn(a, 'col-todo', 'Later', LOCAL);
    deleteColumn(a, 'col-doing', LOCAL);

    restoreBoard(a, version, LOCAL);
    expect(readBoard(a)).toEqual(readBoard(version));
    expect(layout(a)).toEqual({ 'To do': ['a', 'b'], Doing: ['c'] });
  });

  it('is one undo step, and redo restores again', () => {
    const { a } = board();
    const undo = createBoardUndoManager(a, LOCAL);
    const version = versionOf(a);
    deleteCard(a, 'card-cccc', LOCAL);
    addCard(a, { id: 'card-dddd', columnId: 'col-todo', title: 'd' }, LOCAL);
    const before = readBoard(a);

    restoreBoard(a, version, LOCAL);
    expect(readBoard(a)).toEqual(readBoard(version));
    undo.undo();
    expect(readBoard(a)).toEqual(before);
    undo.redo();
    expect(readBoard(a)).toEqual(readBoard(version));
  });

  it('reaches the other replicas like any edit, and its undo does too', () => {
    const { a, b } = board();
    const undo = createBoardUndoManager(a, LOCAL);
    const version = versionOf(a);
    moveCard(a, 'card-cccc', { columnId: 'col-todo', index: 0 }, LOCAL);
    exchange(a, b);
    const before = readBoard(b);

    restoreBoard(a, version, LOCAL);
    exchange(a, b);
    expect(readBoard(b)).toEqual(readBoard(version));
    undo.undo();
    exchange(a, b);
    expect(readBoard(b)).toEqual(before);
  });

  it('converges with concurrent edits, keeping the ones it didn’t touch', () => {
    const { a, b } = board();
    const version = versionOf(a);
    editCard(a, 'card-aaaa', { title: 'a2' }, LOCAL);
    deleteCard(a, 'card-cccc', LOCAL);
    exchange(a, b);

    // While A restores, B (not yet seeing it) adds a card, renames one the restore leaves as is,
    // and moves one the restore puts back.
    restoreBoard(a, version, LOCAL);
    addCard(b, { id: 'card-eeee', columnId: 'col-doing', title: 'e' }, LOCAL);
    editCard(b, 'card-bbbb', { title: 'b by B' }, LOCAL);
    moveCard(b, 'card-aaaa', { columnId: 'col-doing', index: 0 }, LOCAL);
    exchange(a, b);

    expect(readBoard(a)).toEqual(readBoard(b));
    const titles = layout(a);
    expect(titles['Doing']).toContain('e');
    expect(titles['To do']).toContain('b by B');
    expect(Object.values(titles).flat().sort()).toEqual(['a', 'b by B', 'c', 'e']);
  });

  it('converges when two replicas restore different versions at once', () => {
    const { a, b } = board();
    const first = versionOf(a);
    moveCard(a, 'card-aaaa', { columnId: 'col-doing', index: 0 }, LOCAL);
    addCard(a, { id: 'card-dddd', columnId: 'col-todo', title: 'd' }, LOCAL);
    exchange(a, b);
    const second = versionOf(a);
    deleteColumn(a, 'col-doing', LOCAL);
    exchange(a, b);

    restoreBoard(a, first, LOCAL);
    restoreBoard(b, second, LOCAL);
    exchange(a, b);
    expect(readBoard(a)).toEqual(readBoard(b));
  });

  it('copies only well-formed entries and leaves the board’s meta alone', () => {
    const { a } = board();
    const version = versionOf(a);
    version.transact(() => {
      version.getMap(BOARD_FIELDS.cards).set('bad', 'not a map');
      version.getMap(BOARD_FIELDS.cards).set('x', new Y.Map());
    });
    ensureBoardMeta(a, { createdAt: 42 }, SETUP);

    restoreBoard(a, version, LOCAL);
    expect(a.getMap(BOARD_FIELDS.cards).has('bad')).toBe(false);
    expect(a.getMap(BOARD_FIELDS.cards).has('x')).toBe(false);
    expect(a.getMap(BOARD_FIELDS.meta).get('createdAt')).toBe(42);
    expect(readBoard(a)).toEqual(readBoard(version));
  });

  it('changes nothing when the board already matches the version', () => {
    const { a } = board();
    const version = versionOf(a);
    const before = Y.encodeStateVector(a);
    restoreBoard(a, version, LOCAL);
    expect(Y.encodeStateVector(a)).toEqual(before);
  });
});
