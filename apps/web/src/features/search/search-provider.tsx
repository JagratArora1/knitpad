import { useRouteContext } from '@tanstack/react-router';
import { useEffect, useMemo, type ReactNode } from 'react';
import type * as Y from 'yjs';
import { SearchContext } from './search-context.ts';
import { createSearchSession } from './search-session.ts';

function safeLocalStorage(): Storage | null {
  try {
    return globalThis.localStorage;
  } catch {
    return null;
  }
}

/**
 * Gives a workspace's pages its search session (M6 box 4, D58). Nothing loads until search is
 * used; once it has been, later visits start it when the browser is idle.
 */
export function SearchProvider({
  workspaceId,
  workspace,
  children,
}: {
  workspaceId: string;
  /** The workspace's index doc, or null while it opens. */
  workspace: Y.Doc | null;
  children: ReactNode;
}) {
  const { localStore, startSearchWorker: startWorker } = useRouteContext({ from: '__root__' });
  const session = useMemo(
    () =>
      workspace === null
        ? null
        : createSearchSession({
            workspaceId,
            workspace,
            localStore,
            startWorker,
            storage: safeLocalStorage(),
          }),
    [workspaceId, workspace, localStore, startWorker],
  );

  useEffect(() => {
    if (session === null) return;
    let idle: number | null = null;
    if (session.wasEnabled()) {
      // After the page has settled: indexing reads every note.
      idle = window.setTimeout(() => session.start(), 1_000);
    }
    return () => {
      if (idle !== null) window.clearTimeout(idle);
      session.stop();
    };
  }, [session]);

  return <SearchContext value={session}>{children}</SearchContext>;
}
