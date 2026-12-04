import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import {
  addCard,
  addColumn,
  deleteCard,
  deleteColumn,
  editCard,
  moveCard,
  readBoard,
  renameColumn,
  type BoardView,
} from './board.ts';
import { BOARD_FIELDS } from './schema.ts';
import { propertyParams } from './test-support/property.ts';

/**
 * M4 property tests for the board (PLAN box 3, D49). 2 to 4 replicas apply random board operations,
 * and random pairs sync now and then (some never do: partitions). After a full exchange:
 * - every replica shows the same board;
 * - every card that exists is shown exactly once (in one column, or as a stray);
 * - each column's order is total: sorted by (position, id), no duplicates.
 */

const COLUMN_IDS = ['col-aaaa', 'col-bbbb', 'col-cccc', 'col-dddd'] as const;
const CARD_IDS = ['card-001', 'card-002', 'card-003', 'card-004', 'card-005', 'card-006'] as const;

type Op =
  | { kind: 'addColumn'; at: number; column: number }
  | { kind: 'renameColumn'; at: number; column: number; title: string }
  | { kind: 'deleteColumn'; at: number; column: number }
  | { kind: 'addCard'; at: number; card: number; column: number }
  | { kind: 'editCard'; at: number; card: number; title: string }
  | { kind: 'deleteCard'; at: number; card: number }
  | { kind: 'moveCard'; at: number; card: number; column: number; index: number }
  | { kind: 'sync'; from: number; to: number };

const at = fc.nat({ max: 3 });
const column = fc.nat({ max: COLUMN_IDS.length - 1 });
const card = fc.nat({ max: CARD_IDS.length - 1 });
const title = fc.string({ maxLength: 6 });

const op: fc.Arbitrary<Op> = fc.oneof(
  { arbitrary: fc.record({ kind: fc.constant('addColumn' as const), at, column }), weight: 2 },
  {
    arbitrary: fc.record({ kind: fc.constant('renameColumn' as const), at, column, title }),
    weight: 1,
  },
  { arbitrary: fc.record({ kind: fc.constant('deleteColumn' as const), at, column }), weight: 1 },
  { arbitrary: fc.record({ kind: fc.constant('addCard' as const), at, card, column }), weight: 3 },
  { arbitrary: fc.record({ kind: fc.constant('editCard' as const), at, card, title }), weight: 1 },
  { arbitrary: fc.record({ kind: fc.constant('deleteCard' as const), at, card }), weight: 1 },
  {
    arbitrary: fc.record({
      kind: fc.constant('moveCard' as const),
      at,
      card,
      column,
      index: fc.integer({ min: -1, max: 6 }),
    }),
    weight: 5,
  },
  { arbitrary: fc.record({ kind: fc.constant('sync' as const), from: at, to: at }), weight: 3 },
);

/** A seeded random source per replica, so fast-check's replay reproduces the keys too. */
function seeded(seed: number): () => number {
  let state = seed >>> 0 || 1;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 2 ** 32;
  };
}

function sync(from: Y.Doc, to: Y.Doc): void {
  Y.applyUpdate(to, Y.encodeStateAsUpdate(from, Y.encodeStateVector(to)), 'remote');
}

/** Applies one operation where it is allowed on that replica; skipped otherwise, like a UI would. */
function apply(doc: Y.Doc, operation: Exclude<Op, { kind: 'sync' }>, random: () => number): void {
  const view = readBoard(doc);
  const columnIds = new Set(view.columns.map((c) => c.id));
  const cards = doc.getMap(BOARD_FIELDS.cards);
  const columnId = 'column' in operation ? COLUMN_IDS[operation.column] : undefined;
  const cardId = 'card' in operation ? CARD_IDS[operation.card] : undefined;
  switch (operation.kind) {
    case 'addColumn':
      if (columnId !== undefined && !doc.getMap(BOARD_FIELDS.columns).has(columnId)) {
        addColumn(doc, { id: columnId, title: columnId }, 'local', random);
      }
      return;
    case 'renameColumn':
      if (columnId !== undefined) renameColumn(doc, columnId, operation.title, 'local');
      return;
    case 'deleteColumn':
      if (columnId !== undefined) deleteColumn(doc, columnId, 'local');
      return;
    case 'addCard':
      if (
        cardId !== undefined &&
        columnId !== undefined &&
        columnIds.has(columnId) &&
        !cards.has(cardId)
      ) {
        addCard(doc, { id: cardId, columnId, title: cardId }, 'local', random);
      }
      return;
    case 'editCard':
      if (cardId !== undefined) editCard(doc, cardId, { title: operation.title }, 'local');
      return;
    case 'deleteCard':
      if (cardId !== undefined) deleteCard(doc, cardId, 'local');
      return;
    case 'moveCard':
      if (cardId !== undefined && columnId !== undefined) {
        moveCard(doc, cardId, { columnId, index: operation.index }, 'local', random);
      }
      return;
  }
}

function shownCardIds(view: BoardView): string[] {
  return [...view.columns.flatMap((c) => c.cards), ...view.strays].map((c) => c.id);
}

describe('board operations converge (property)', () => {
  it('every replica ends with the same board; each card once; a total order', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 2, max: 4 }),
        fc.array(op, { minLength: 1, maxLength: 60 }),
        fc.integer(),
        (replicas, ops, seed) => {
          const docs = Array.from({ length: replicas }, (_, i) => {
            const doc = new Y.Doc();
            doc.clientID = i + 1;
            return doc;
          });
          const randoms = docs.map((_, i) => seeded(seed + i * 7919));
          for (const operation of ops) {
            if (operation.kind === 'sync') {
              const from = docs[operation.from % replicas];
              const to = docs[operation.to % replicas];
              if (from !== undefined && to !== undefined && from !== to) sync(from, to);
              continue;
            }
            const index = operation.at % replicas;
            const doc = docs[index];
            const random = randoms[index];
            if (doc !== undefined && random !== undefined) apply(doc, operation, random);
          }
          // Full exchange: everyone gets everything.
          for (const a of docs) for (const b of docs) if (a !== b) sync(a, b);

          const views = docs.map(readBoard);
          for (const view of views) expect(view).toEqual(views[0]);
          const view = views[0];
          if (view === undefined) return;

          const shown = shownCardIds(view);
          const existing = [...(docs[0]?.getMap(BOARD_FIELDS.cards).keys() ?? [])];
          expect([...shown].sort()).toEqual([...existing].sort());
          expect(new Set(shown).size).toBe(shown.length);

          for (const col of view.columns) {
            const own = col.cards.filter((c) => !c.recovered);
            const sorted = [...own].sort((a, b) =>
              a.position === b.position ? (a.id < b.id ? -1 : 1) : a.position < b.position ? -1 : 1,
            );
            expect(own.map((c) => c.id)).toEqual(sorted.map((c) => c.id));
            expect(own.every((c) => c.columnId === col.id)).toBe(true);
          }
          const known = new Set(view.columns.map((c) => c.id));
          for (const c of [...view.columns.flatMap((col) => col.cards), ...view.strays]) {
            expect(c.recovered).toBe(!known.has(c.columnId));
          }
        },
      ),
      propertyParams(),
    );
  });
});
