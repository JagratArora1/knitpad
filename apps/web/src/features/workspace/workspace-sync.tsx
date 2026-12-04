import { can } from '@knitpad/shared';
import { Link, useLocation, useRouteContext } from '@tanstack/react-router';
import { useRef, useState, useSyncExternalStore } from 'react';
import { accountErrorMessage } from '../account/messages.ts';
import { useAccount } from '../account/use-account.ts';
import { ShareDialog } from '../share/share-dialog.tsx';

const NO_GRANTS = { subscribe: () => () => undefined, getSnapshot: () => null };

const ROLE_LABEL = { owner: 'Owner', editor: 'Can edit', viewer: 'Can view' } as const;

/**
 * Where a workspace syncs (M4), at the foot of its sidebar. Signed out: an invitation to sign in.
 * Signed in: either "Synced" with the account's role, or "Publish to sync", which registers this
 * local workspace on the server; its docs then start syncing and the CRDT merge uploads them.
 * Local-only builds (no sync server) show nothing.
 */
export function WorkspaceSync({ workspaceId }: { workspaceId: string }) {
  const { account, state } = useAccount();
  const { shares } = useRouteContext({ from: '__root__' });
  const grantSource = shares ?? NO_GRANTS;
  const grants = useSyncExternalStore(
    grantSource.subscribe,
    grantSource.getSnapshot,
    grantSource.getSnapshot,
  );
  const { pathname } = useLocation();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sharing, setSharing] = useState(false);
  const shareButton = useRef<HTMLButtonElement>(null);

  if (account === null || state === null || state.status === 'unknown') return null;

  const box = 'kp-enter space-y-2 rounded-xl border border-line bg-raised/70 p-3 text-sm';
  const memberRole = state.user === null ? undefined : state.workspaces.get(workspaceId);
  const grantRole = grants?.live.get(workspaceId);
  const ended = memberRole === undefined && (grants?.ended.has(workspaceId) ?? false);

  // A share link to it stopped working: what this device had stays, read-only, and says why.
  if (ended) {
    return (
      <section aria-label="Sync" className={box}>
        <p className="flex items-center gap-2 font-medium">
          <span aria-hidden="true" className="size-2 rounded-full bg-muted" />
          Access ended
        </p>
        <p className="leading-relaxed text-muted">
          The link to this workspace was revoked or expired. This is what this device last had; it
          no longer syncs. Ask the owner for a new link.
        </p>
      </section>
    );
  }

  // Opened through a share link (and not a member): say so, with what the link allows.
  if (memberRole === undefined && grantRole !== undefined) {
    return (
      <section aria-label="Sync" className={`${box} flex items-center justify-between gap-2`}>
        <p className="flex items-center gap-2 font-medium">
          <span aria-hidden="true" className="size-2 rounded-full bg-success" />
          Shared with you
        </p>
        <span className="rounded-full bg-accent-soft px-2 py-0.5 text-xs font-medium">
          {ROLE_LABEL[grantRole]}
        </span>
      </section>
    );
  }

  if (state.user === null) {
    return (
      <section aria-label="Sync" className={box}>
        <p className="leading-relaxed text-muted">
          These notes live in this browser. Sign in to sync them across your devices.
        </p>
        <Link
          to="/sign-in"
          search={{ next: pathname }}
          className="inline-block font-medium text-accent-strong underline-offset-4 hover:underline"
        >
          Sign in to sync
        </Link>
      </section>
    );
  }

  const role = state.workspaces.get(workspaceId);
  if (role !== undefined) {
    return (
      <section aria-label="Sync" className={box}>
        <div className="flex items-center justify-between gap-2">
          <p className="flex items-center gap-2 font-medium">
            <span aria-hidden="true" className="size-2 rounded-full bg-success" />
            Synced to your account
          </p>
          <span className="rounded-full bg-accent-soft px-2 py-0.5 text-xs font-medium">
            {ROLE_LABEL[role]}
          </span>
        </div>
        {can(role, 'workspace.share') && (
          <>
            <button
              ref={shareButton}
              type="button"
              onClick={() => setSharing(true)}
              className="kp-press w-full rounded-xl border border-line bg-surface px-3 py-2 font-medium shadow-soft hover:shadow-lift"
            >
              Share
            </button>
            <ShareDialog
              account={account}
              workspaceId={workspaceId}
              open={sharing}
              onClose={() => {
                setSharing(false);
                shareButton.current?.focus();
              }}
            />
          </>
        )}
      </section>
    );
  }

  async function publish(): Promise<void> {
    if (pending || account === null) return;
    setPending(true);
    setError(null);
    try {
      await account.publishWorkspace(workspaceId);
    } catch (failure) {
      setError(accountErrorMessage(failure));
    } finally {
      setPending(false);
    }
  }

  return (
    <section aria-label="Sync" className={box}>
      <p className="leading-relaxed text-muted">
        Only on this device. Publish it to your account to sync it everywhere you sign in.
      </p>
      {error !== null && (
        <p role="alert" className="text-xs font-medium text-danger">
          {error}
        </p>
      )}
      <button
        type="button"
        onClick={() => void publish()}
        aria-disabled={pending}
        className="kp-press w-full rounded-xl bg-ink px-3 py-2 font-medium text-canvas shadow-soft hover:shadow-lift aria-disabled:cursor-progress aria-disabled:opacity-70"
      >
        {pending ? 'Publishing…' : 'Publish to sync'}
      </button>
    </section>
  );
}
