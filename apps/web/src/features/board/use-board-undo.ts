import { createBoardUndoManager } from '@knitpad/shared';
import { useMemo, useSyncExternalStore } from 'react';
import type * as Y from 'yjs';
import { LOCAL_ORIGIN } from '../../lib/crdt/origins.ts';

/**
 * One undo manager per open board doc, made on first use. History lasts as long as the doc stays
 * open (re-renders and quick remounts keep it); Yjs destroys the manager with the doc.
 */
const managers = new WeakMap<Y.Doc, Y.UndoManager>();

function boardUndoManager(board: Y.Doc): Y.UndoManager {
  let manager = managers.get(board);
  if (manager === undefined) {
    manager = createBoardUndoManager(board, LOCAL_ORIGIN);
    managers.set(board, manager);
  }
  return manager;
}

const STACK_EVENTS = ['stack-item-added', 'stack-item-popped', 'stack-cleared'] as const;

export interface BoardUndo {
  canUndo: boolean;
  canRedo: boolean;
  /** Takes back this person's last step on the board; false if there was nothing to take back. */
  undo: () => boolean;
  redo: () => boolean;
}

/** Per-user undo and redo for a board (M5, D53): only this person's own changes. */
export function useBoardUndo(board: Y.Doc): BoardUndo {
  const manager = useMemo(() => boardUndoManager(board), [board]);
  const subscribe = useMemo(
    () => (listener: () => void) => {
      for (const name of STACK_EVENTS) manager.on(name, listener);
      return () => {
        for (const name of STACK_EVENTS) manager.off(name, listener);
      };
    },
    [manager],
  );
  const canUndo = useSyncExternalStore(subscribe, () => manager.canUndo());
  const canRedo = useSyncExternalStore(subscribe, () => manager.canRedo());
  // Stable for the board's lifetime, so a key listener using them is attached once.
  const commands = useMemo(
    () => ({ undo: () => manager.undo() !== null, redo: () => manager.redo() !== null }),
    [manager],
  );
  return { canUndo, canRedo, ...commands };
}
