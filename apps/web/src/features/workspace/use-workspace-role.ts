import type { Role } from '@knitpad/shared';
import { useRouteContext } from '@tanstack/react-router';
import { useSyncExternalStore } from 'react';

const NOTHING = { subscribe: () => () => undefined, getSnapshot: () => null };

/**
 * This device's role in a workspace (M4, D50): the account's membership, else the role a working
 * share link grants, else `viewer` if a link to it stopped working (what this device kept is
 * read-only), else null for a workspace that only lives here (where everything is allowed).
 * The UI uses it to hide controls; the sync server enforces it.
 */
export function useWorkspaceRole(workspaceId: string): Role | null {
  const { account, shares } = useRouteContext({ from: '__root__' });
  const accountSource = account ?? NOTHING;
  const sharesSource = shares ?? NOTHING;
  const state = useSyncExternalStore(
    accountSource.subscribe,
    accountSource.getSnapshot,
    accountSource.getSnapshot,
  );
  const grants = useSyncExternalStore(
    sharesSource.subscribe,
    sharesSource.getSnapshot,
    sharesSource.getSnapshot,
  );
  const member = state?.user !== null ? state?.workspaces.get(workspaceId) : undefined;
  return (
    member ?? grants?.live.get(workspaceId) ?? (grants?.ended.has(workspaceId) ? 'viewer' : null)
  );
}
