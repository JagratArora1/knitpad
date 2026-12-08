import * as Y from 'yjs';
import { isValidId } from './doc-names.ts';
import { BOARD_FIELDS } from './schema.ts';

/**
 * Restoring a board version (M5, D55) is a forward edit, never a rewind: the live board is changed,
 * in one transaction, into what `version` holds. Columns and cards the version lacks are deleted,
 * missing ones are re-created under their old ids, and changed fields are set; fields already
 * equal aren't touched, so a concurrent edit to them survives. With the app's local origin, the
 * board's undo manager (board-undo.ts) takes the whole restore back in one step.
 *
 * Only well-formed entries are copied (string fields, valid ids), as `readBoard` would read them.
 * The board's `meta` (creation time, schema version) is left alone.
 */
export function restoreBoard(board: Y.Doc, version: Y.Doc, origin: unknown): void {
  board.transact(() => {
    copyEntries(
      board.getMap(BOARD_FIELDS.columns),
      version.getMap(BOARD_FIELDS.columns),
      COLUMN_KEYS,
    );
    copyEntries(board.getMap(BOARD_FIELDS.cards), version.getMap(BOARD_FIELDS.cards), CARD_KEYS);
  }, origin);
}

const COLUMN_KEYS = ['title', 'position'] as const;
const CARD_KEYS = ['title', 'columnId', 'position', 'noteId'] as const;

function copyEntries(live: Y.Map<unknown>, target: Y.Map<unknown>, keys: readonly string[]): void {
  for (const id of [...live.keys()]) {
    if (!(target.get(id) instanceof Y.Map)) live.delete(id);
  }
  for (const [id, entry] of target) {
    if (!(entry instanceof Y.Map) || !isValidId(id)) continue;
    let current = live.get(id);
    if (!(current instanceof Y.Map)) {
      current = new Y.Map<unknown>();
      live.set(id, current);
    }
    const into = current as Y.Map<unknown>;
    for (const key of keys) {
      const value: unknown = (entry as Y.Map<unknown>).get(key);
      if (typeof value === 'string') {
        if (into.get(key) !== value) into.set(key, value);
      } else if (into.has(key)) {
        into.delete(key);
      }
    }
  }
}
