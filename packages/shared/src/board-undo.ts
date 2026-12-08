/**
 * Per-user undo for a board (M5, D53): a Yjs UndoManager over the board's columns and cards that
 * records only the changes made with this replica's own origin, so undo and redo only ever take
 * back this person's own steps, never someone else's. A board's meta is outside its scope.
 *
 * Undo is a write like any other: it sets each field this step changed (a card's column, position
 * or title, a column's title) back to the value it had before, and brings back whole cards and
 * columns the step deleted, with all their fields. If someone changed the same field since, the
 * last write wins, as it does for every edit; here that is the undo.
 *
 * Two departures from Yjs 13.6.33's defaults, both found by the board property test:
 *
 * - `ignoreRemoteMapChanges: true`. By default undo never overwrites a field another replica
 *   wrote, and that loses cards on every replica: undoing a move that had won over a concurrent
 *   move empties the card's column and position (Yjs deletes this replica's value and restores
 *   nothing), and undoing a card's deletion after someone moved it meanwhile brings it back with
 *   its title only. A card without a column and position can't be shown.
 * - `clear` keeps what it drops. Yjs keeps deleted items an undo step may bring back from garbage
 *   collection, and clearing a stack (which every new change does to the redo stack) releases the
 *   items of the dropped steps and all their parents, even parents that older steps still need.
 *   Once such a parent, say a card brought back by an earlier undo, is deleted by someone else, it
 *   is collected, and undoing the older step throws inside Yjs. Here nothing is released: those
 *   items stay in memory until the board is closed, a few bytes each.
 */
import * as Y from 'yjs';
import { BOARD_FIELDS } from './schema.ts';

export interface BoardUndoOptions {
  /**
   * Changes closer together than this (ms) are undone as one step. Default 0: every board change is
   * one deliberate action (a move, a rename committed with Enter, a delete), so each is its own
   * step. Yjs's default of 500 is meant for typing, and would merge two quick moves into one.
   */
  captureTimeout?: number;
}

class BoardUndoManager extends Y.UndoManager {
  // Same as Yjs's `clear`, minus releasing the dropped steps' items for garbage collection.
  override clear(clearUndoStack = true, clearRedoStack = true): void {
    const undo = clearUndoStack && this.canUndo();
    const redo = clearRedoStack && this.canRedo();
    if (!undo && !redo) return;
    if (clearUndoStack) this.undoStack = [];
    if (clearRedoStack) this.redoStack = [];
    this.emit('stack-cleared', [
      { undoStackCleared: clearUndoStack, redoStackCleared: clearRedoStack },
    ]);
  }
}

/** An undo manager for `board` that tracks transactions made with `trackedOrigin` only. */
export function createBoardUndoManager(
  board: Y.Doc,
  trackedOrigin: unknown,
  options: BoardUndoOptions = {},
): Y.UndoManager {
  return new BoardUndoManager(
    [board.getMap<unknown>(BOARD_FIELDS.columns), board.getMap<unknown>(BOARD_FIELDS.cards)],
    {
      trackedOrigins: new Set([trackedOrigin]),
      captureTimeout: options.captureTimeout ?? 0,
      ignoreRemoteMapChanges: true,
    },
  );
}
