import { listDocEntries, type DocEntry } from '@knitpad/shared';
import { useMemo, useSyncExternalStore } from 'react';
import type * as Y from 'yjs';

const NONE: DocEntry[] = [];

/**
 * The live list of a workspace's notes and boards, derived from the index doc on every change
 * (nothing derived is stored in Yjs). Returns an empty list while the doc is not open.
 */
export function useWorkspaceEntries(workspace: Y.Doc | null): DocEntry[] {
  const source = useMemo(() => {
    if (workspace === null) {
      return { subscribe: () => () => undefined, getSnapshot: () => NONE };
    }
    let snapshot = listDocEntries(workspace);
    return {
      subscribe: (listener: () => void) => {
        // The doc may have changed between render and subscribe (stored state arriving).
        snapshot = listDocEntries(workspace);
        const onUpdate = (): void => {
          snapshot = listDocEntries(workspace);
          listener();
        };
        workspace.on('update', onUpdate);
        return () => workspace.off('update', onUpdate);
      },
      getSnapshot: () => snapshot,
    };
  }, [workspace]);
  return useSyncExternalStore(source.subscribe, source.getSnapshot);
}
