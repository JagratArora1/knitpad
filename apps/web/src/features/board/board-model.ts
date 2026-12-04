import type { BoardView, CardView, ColumnView } from '@knitpad/shared';

/**
 * The board's UI model (M4): where a card is, where a keyboard move would drop it, and what to
 * announce. Pure functions over `readBoard`'s view, so the keyboard path and the pointer path share
 * one notion of a slot, and both are tested without a browser.
 *
 * A slot is `{ columnId, index }`, the index counted among the column's cards other than the one
 * moving, exactly as `moveCard` (packages/shared/src/board.ts) takes it.
 */
export interface Slot {
  columnId: string;
  index: number;
}

/** A keyboard move in progress: nothing is written until it drops. */
export interface KeyboardMove {
  cardId: string;
  from: Slot;
  to: Slot;
}

export type ArrowKey = 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight';

export function isArrowKey(key: string): key is ArrowKey {
  return key === 'ArrowUp' || key === 'ArrowDown' || key === 'ArrowLeft' || key === 'ArrowRight';
}

/** The card and its slot, or null if it isn't on the board. */
export function locate(view: BoardView, cardId: string): { card: CardView; slot: Slot } | null {
  for (const column of view.columns) {
    const index = column.cards.findIndex((card) => card.id === cardId);
    const card = column.cards[index];
    if (card !== undefined) return { card, slot: { columnId: column.id, index } };
  }
  return null;
}

function others(column: ColumnView, cardId: string): CardView[] {
  return column.cards.filter((card) => card.id !== cardId);
}

/** The board as it would look with the moving card in its target slot (for the keyboard path). */
export function preview(view: BoardView, move: KeyboardMove | null): BoardView {
  if (move === null) return view;
  const found = locate(view, move.cardId);
  if (found === null) return view;
  return {
    ...view,
    columns: view.columns.map((column) => {
      const rest = others(column, move.cardId);
      if (column.id !== move.to.columnId) return { ...column, cards: rest };
      const index = Math.min(move.to.index, rest.length);
      return { ...column, cards: [...rest.slice(0, index), found.card, ...rest.slice(index)] };
    }),
  };
}

/**
 * Where an arrow key takes a keyboard move: up and down within the column, left and right to the
 * neighbouring column at the same height (or its end). Stays put at the edges.
 */
export function step(view: BoardView, move: KeyboardMove, key: ArrowKey): Slot {
  const columnIndex = view.columns.findIndex((column) => column.id === move.to.columnId);
  const column = view.columns[columnIndex];
  if (column === undefined) return move.to;
  const size = others(column, move.cardId).length;
  switch (key) {
    case 'ArrowUp':
      return { ...move.to, index: Math.max(0, move.to.index - 1) };
    case 'ArrowDown':
      return { ...move.to, index: Math.min(size, move.to.index + 1) };
    case 'ArrowLeft':
    case 'ArrowRight': {
      const next = view.columns[columnIndex + (key === 'ArrowLeft' ? -1 : 1)];
      if (next === undefined) return move.to;
      return {
        columnId: next.id,
        index: Math.min(move.to.index, others(next, move.cardId).length),
      };
    }
  }
}

/**
 * The slot for a pointer drop: on a card's top or bottom half, before or after that card; on a
 * column's empty space (no card), at its end.
 */
export function dropSlot(
  view: BoardView,
  movingId: string,
  target: { columnId: string; cardId?: string; edge?: 'top' | 'bottom' | 'left' | 'right' | null },
): Slot | null {
  const column = view.columns.find((c) => c.id === target.columnId);
  if (column === undefined) return null;
  const rest = others(column, movingId);
  if (target.cardId === undefined || target.cardId === movingId) {
    if (target.cardId === movingId) return locate(view, movingId)?.slot ?? null;
    return { columnId: column.id, index: rest.length };
  }
  const index = rest.findIndex((card) => card.id === target.cardId);
  if (index < 0) return { columnId: column.id, index: rest.length };
  return { columnId: column.id, index: target.edge === 'bottom' ? index + 1 : index };
}

/** Whether a slot is where the card already is (a drop there changes nothing). */
export function isSameSlot(view: BoardView, cardId: string, slot: Slot): boolean {
  const found = locate(view, cardId);
  return found !== null && found.slot.columnId === slot.columnId && found.slot.index === slot.index;
}

function untitled(title: string, fallback: string): string {
  return title.trim() === '' ? fallback : title;
}

/** "column To do, position 2 of 5", counting the moving card in the column. */
function where(view: BoardView, cardId: string, slot: Slot): string {
  const column = view.columns.find((c) => c.id === slot.columnId);
  if (column === undefined) return 'nowhere';
  const size = others(column, cardId).length + 1;
  return `column ${untitled(column.title, 'Untitled column')}, position ${String(
    slot.index + 1,
  )} of ${String(size)}`;
}

/** Screen-reader announcements for the keyboard path (the board's polite live region). */
export const ANNOUNCE = {
  pickedUp(view: BoardView, move: KeyboardMove, title: string): string {
    return `Picked up ${untitled(title, 'untitled card')}, ${where(view, move.cardId, move.from)}. Use the arrow keys to move it, Space to drop it, Escape to cancel.`;
  },
  moved(view: BoardView, move: KeyboardMove, title: string): string {
    return `${untitled(title, 'Untitled card')}: ${where(view, move.cardId, move.to)}.`;
  },
  dropped(view: BoardView, cardId: string, slot: Slot, title: string): string {
    return `Dropped ${untitled(title, 'untitled card')} in ${where(view, cardId, slot)}.`;
  },
  cancelled(view: BoardView, move: KeyboardMove, title: string): string {
    return `Move cancelled. ${untitled(title, 'Untitled card')} is back in ${where(view, move.cardId, move.from)}.`;
  },
};
