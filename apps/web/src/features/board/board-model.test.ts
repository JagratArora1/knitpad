import type { BoardView, CardView } from '@knitpad/shared';
import { describe, expect, it } from 'vitest';
import {
  ANNOUNCE,
  dropSlot,
  isArrowKey,
  isSameSlot,
  locate,
  preview,
  step,
  type KeyboardMove,
} from './board-model.ts';

function card(id: string, columnId: string, position: string): CardView {
  return { id, columnId, position, title: id, recovered: false };
}

/** To do: a, b, c; Doing: d; Done: empty. */
const VIEW: BoardView = {
  columns: [
    {
      id: 'todo',
      title: 'To do',
      position: '1',
      cards: [card('a', 'todo', '1'), card('b', 'todo', '2'), card('c', 'todo', '3')],
    },
    { id: 'doing', title: 'Doing', position: '2', cards: [card('d', 'doing', '1')] },
    { id: 'done', title: '', position: '3', cards: [] },
  ],
  strays: [],
};

const ids = (view: BoardView) => view.columns.map((c) => c.cards.map((x) => x.id));

function moving(cardId: string, to = locate(VIEW, cardId)?.slot): KeyboardMove {
  const from = locate(VIEW, cardId)?.slot;
  if (from === undefined || to === undefined) throw new Error('no such card');
  return { cardId, from, to };
}

describe('board model', () => {
  it('locates a card by column and index', () => {
    expect(locate(VIEW, 'b')?.slot).toEqual({ columnId: 'todo', index: 1 });
    expect(locate(VIEW, 'zz')).toBeNull();
  });

  it('previews a keyboard move without changing the board', () => {
    expect(ids(preview(VIEW, moving('a', { columnId: 'todo', index: 2 })))).toEqual([
      ['b', 'c', 'a'],
      ['d'],
      [],
    ]);
    expect(ids(preview(VIEW, moving('a', { columnId: 'done', index: 0 })))).toEqual([
      ['b', 'c'],
      ['d'],
      ['a'],
    ]);
    expect(preview(VIEW, null)).toBe(VIEW);
    expect(ids(VIEW)).toEqual([['a', 'b', 'c'], ['d'], []]);
  });

  it('steps up and down inside a column and across columns, stopping at the edges', () => {
    const a = moving('a');
    expect(step(VIEW, a, 'ArrowUp')).toEqual({ columnId: 'todo', index: 0 });
    expect(step(VIEW, a, 'ArrowDown')).toEqual({ columnId: 'todo', index: 1 });
    expect(step(VIEW, moving('a', { columnId: 'todo', index: 2 }), 'ArrowDown')).toEqual({
      columnId: 'todo',
      index: 2,
    });
    expect(step(VIEW, a, 'ArrowLeft')).toEqual({ columnId: 'todo', index: 0 });
    // Right from the third slot of To do: Doing has one card, so the end of Doing.
    expect(step(VIEW, moving('c'), 'ArrowRight')).toEqual({ columnId: 'doing', index: 1 });
    expect(step(VIEW, moving('d', { columnId: 'done', index: 0 }), 'ArrowRight')).toEqual({
      columnId: 'done',
      index: 0,
    });
    expect(isArrowKey('ArrowLeft')).toBe(true);
    expect(isArrowKey('Enter')).toBe(false);
  });

  it('turns a pointer drop on a card half or a column into a slot', () => {
    expect(dropSlot(VIEW, 'a', { columnId: 'todo', cardId: 'c', edge: 'bottom' })).toEqual({
      columnId: 'todo',
      index: 2,
    });
    expect(dropSlot(VIEW, 'a', { columnId: 'todo', cardId: 'c', edge: 'top' })).toEqual({
      columnId: 'todo',
      index: 1,
    });
    expect(dropSlot(VIEW, 'a', { columnId: 'doing', cardId: 'd', edge: 'top' })).toEqual({
      columnId: 'doing',
      index: 0,
    });
    expect(dropSlot(VIEW, 'a', { columnId: 'done' })).toEqual({ columnId: 'done', index: 0 });
    expect(dropSlot(VIEW, 'a', { columnId: 'todo', cardId: 'a', edge: 'top' })).toEqual({
      columnId: 'todo',
      index: 0,
    });
    expect(dropSlot(VIEW, 'a', { columnId: 'gone' })).toBeNull();
    expect(isSameSlot(VIEW, 'b', { columnId: 'todo', index: 1 })).toBe(true);
    expect(isSameSlot(VIEW, 'b', { columnId: 'todo', index: 2 })).toBe(false);
  });

  it('announces each step with the column and position, counting the moving card', () => {
    const a = moving('a', { columnId: 'doing', index: 1 });
    expect(ANNOUNCE.pickedUp(VIEW, moving('a'), 'a')).toBe(
      'Picked up a, column To do, position 1 of 3. Use the arrow keys to move it, Space to drop it, Escape to cancel.',
    );
    expect(ANNOUNCE.moved(VIEW, a, 'a')).toBe('a: column Doing, position 2 of 2.');
    expect(ANNOUNCE.dropped(VIEW, 'a', { columnId: 'done', index: 0 }, '')).toBe(
      'Dropped untitled card in column Untitled column, position 1 of 1.',
    );
    expect(ANNOUNCE.cancelled(VIEW, a, 'a')).toBe(
      'Move cancelled. a is back in column To do, position 1 of 3.',
    );
  });
});
