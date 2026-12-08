import { readBoard, restoreBoard, type BoardView } from '@knitpad/shared';
import * as Y from 'yjs';
import { LOCAL_ORIGIN } from '../../lib/crdt/origins.ts';

/** A board version read into a scratch doc that nothing syncs; null if it can't be read. */
function scratchBoard(state: Uint8Array): Y.Doc | null {
  const scratch = new Y.Doc();
  try {
    Y.applyUpdate(scratch, state);
    return scratch;
  } catch {
    scratch.destroy();
    return null;
  }
}

/** A board version as the board shows it, for the preview; null if it can't be read. */
export function boardVersionView(state: Uint8Array): BoardView | null {
  const scratch = scratchBoard(state);
  if (scratch === null) return null;
  try {
    return readBoard(scratch);
  } finally {
    scratch.destroy();
  }
}

/**
 * Restores a board version (M5, D55) as one forward edit with the local origin, so the board's
 * undo takes it back in one step (`restoreBoard`, packages/shared). False if it can't be read.
 */
export function restoreBoardVersion(board: Y.Doc, state: Uint8Array): boolean {
  const scratch = scratchBoard(state);
  if (scratch === null) return false;
  try {
    restoreBoard(board, scratch, LOCAL_ORIGIN);
    return true;
  } finally {
    scratch.destroy();
  }
}
