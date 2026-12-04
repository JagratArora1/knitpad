import { readWorkspaceName } from '@knitpad/shared';
import { Link } from '@tanstack/react-router';
import { useMemo, useSyncExternalStore } from 'react';
import type * as Y from 'yjs';
import { useYDoc } from '../../lib/local-store/index.ts';
import { useAccount } from '../account/use-account.ts';
import { workspaceDocName } from './default-workspace.ts';

/** A workspace's name from its index doc, live; empty until the doc has one. */
function useWorkspaceName(doc: Y.Doc | null): string {
  const source = useMemo(() => {
    if (doc === null) return { subscribe: () => () => undefined, getSnapshot: () => '' };
    return {
      subscribe: (listener: () => void) => {
        doc.on('update', listener);
        return () => doc.off('update', listener);
      },
      getSnapshot: () => readWorkspaceName(doc),
    };
  }, [doc]);
  return useSyncExternalStore(source.subscribe, source.getSnapshot);
}

function WorkspaceLink({ id, current }: { id: string; current: boolean }) {
  // Opening the index doc syncs it, so another device's workspace gets its name and notes list.
  const workspace = useYDoc(workspaceDocName(id));
  const name = useWorkspaceName(workspace.status === 'ready' ? workspace.doc : null);
  return (
    <Link
      to="/w/$workspaceId"
      params={{ workspaceId: id }}
      className="kp-press flex items-center justify-between gap-3 rounded-xl border border-line bg-surface/80 px-4 py-3 shadow-soft hover:shadow-lift"
    >
      <span className="truncate font-medium">{name === '' ? 'Untitled workspace' : name}</span>
      {current && <span className="shrink-0 text-xs text-muted">This device’s</span>}
    </Link>
  );
}

/**
 * The signed-in account's workspaces on the start page (M4), so a workspace published on one
 * device can be opened on another. Nothing shows when signed out or local-only.
 */
export function SyncedWorkspaces({ currentId }: { currentId: string }) {
  const { state } = useAccount();
  if (state === null || state.user === null || state.workspaces.size === 0) return null;
  return (
    <section aria-labelledby="synced-title" className="space-y-3">
      <h2 id="synced-title" className="text-xs font-semibold uppercase tracking-widest text-muted">
        Your synced workspaces
      </h2>
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {[...state.workspaces.keys()].map((id) => (
          <li key={id} className="kp-enter">
            <WorkspaceLink id={id} current={id === currentId} />
          </li>
        ))}
      </ul>
    </section>
  );
}
