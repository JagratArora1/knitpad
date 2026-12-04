/**
 * What Pragmatic drag and drop carries for the board (D49): a dragged card, and the drop targets
 * (a card, or a column's empty space). Kept apart from the components, so each component file
 * exports only components.
 */

/** Pragmatic drag and drop's data records. */
export type DragData = Record<string | symbol, unknown>;

/** What a dragged card carries (Pragmatic drag and drop's `source.data`). */
export type CardDragData = DragData & { type: 'card'; cardId: string };

export function isCardDragData(data: DragData): data is CardDragData {
  return data['type'] === 'card' && typeof data['cardId'] === 'string';
}

/** Hover or drop over a card: which card, in which column (plus the closest edge, attached). */
export type CardTargetData = DragData & { type: 'card-target'; cardId: string; columnId: string };

export function isCardTargetData(data: DragData): data is CardTargetData {
  return (
    data['type'] === 'card-target' &&
    typeof data['cardId'] === 'string' &&
    typeof data['columnId'] === 'string'
  );
}

/** A drop on a column's empty space (no card under the pointer): the card goes to its end. */
export type ColumnTargetData = DragData & {
  type: 'column-target';
  columnId: string;
};

export function isColumnTargetData(data: DragData): data is ColumnTargetData {
  return data['type'] === 'column-target' && typeof data['columnId'] === 'string';
}
