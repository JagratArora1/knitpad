import { readBoard, type BoardView } from '@knitpad/shared';
import { useMemo, useSyncExternalStore } from 'react';
import type * as Y from 'yjs';

const EMPTY: BoardView = { columns: [], strays: [] };

/**
 * The board, live: derived from the Y.Doc on every change (nothing derived is stored in Yjs).
 * Empty while the doc is not open.
 */
export function useBoardView(board: Y.Doc | null): BoardView {
  const source = useMemo(() => {
    if (board === null) return { subscribe: () => () => undefined, getSnapshot: () => EMPTY };
    let snapshot = readBoard(board);
    return {
      subscribe: (listener: () => void) => {
        // The doc may have changed between render and subscribe (stored state arriving).
        snapshot = readBoard(board);
        const onUpdate = (): void => {
          snapshot = readBoard(board);
          listener();
        };
        board.on('update', onUpdate);
        return () => board.off('update', onUpdate);
      },
      getSnapshot: () => snapshot,
    };
  }, [board]);
  return useSyncExternalStore(source.subscribe, source.getSnapshot);
}
