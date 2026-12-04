import { Link, useNavigate, useParams, useRouteContext } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { AccountApiError } from '../../lib/account/account-api.ts';
import type { ShareGrants } from '../../lib/share/share-grants.ts';
import { AuthCard, FormMessage, NoAccounts } from '../account/auth-ui.tsx';

/** One request per link and store, though React StrictMode runs effects twice in development. */
const attempts = new WeakMap<ShareGrants, Map<string, Promise<{ workspaceId: string }>>>();
function redeemOnce(shares: ShareGrants, token: string): Promise<{ workspaceId: string }> {
  let forStore = attempts.get(shares);
  if (forStore === undefined) {
    forStore = new Map();
    attempts.set(shares, forStore);
  }
  let attempt = forStore.get(token);
  if (attempt === undefined) {
    attempt = shares.redeem(token);
    forStore.set(token, attempt);
  }
  return attempt;
}

function failureMessage(error: unknown): string {
  if (error instanceof AccountApiError && error.code === 'invalid_link') {
    return 'This link has expired or was revoked. Ask whoever shared it for a new one.';
  }
  if (error instanceof AccountApiError && error.code === 'network') {
    return 'Can’t reach the sync server. Check your connection, then open the link again.';
  }
  if (error instanceof AccountApiError && error.code === 'too_many_requests') {
    return 'Too many attempts. Wait a few minutes, then open the link again.';
  }
  return 'Something went wrong opening this link. Try again.';
}

/**
 * Where a share link lands (`/s/<token>`, D50): the link is traded for access to its workspace on
 * this device, then the workspace opens. The link replaces itself in history, so Back doesn't
 * return to it.
 */
export function SharePage() {
  const { token } = useParams({ from: '/s/$token' });
  const { shares } = useRouteContext({ from: '__root__' });
  const navigate = useNavigate();
  const [failure, setFailure] = useState<string | null>(null);

  useEffect(() => {
    if (shares === null) return undefined;
    let current = true;
    redeemOnce(shares, token).then(
      ({ workspaceId }) => {
        if (current)
          void navigate({ to: '/w/$workspaceId', params: { workspaceId }, replace: true });
      },
      (error: unknown) => {
        if (current) setFailure(failureMessage(error));
      },
    );
    return () => {
      current = false;
    };
  }, [shares, token, navigate]);

  if (shares === null) return <NoAccounts />;
  if (failure === null) {
    return (
      <AuthCard title="Opening the shared workspace…">
        <p role="status" className="text-muted">
          One moment.
        </p>
      </AuthCard>
    );
  }
  return (
    <AuthCard title="This link didn’t work">
      <FormMessage tone="error">{failure}</FormMessage>
      <Link
        to="/"
        className="mt-5 inline-block font-medium text-accent-strong underline-offset-4 hover:underline"
      >
        Go to the start page
      </Link>
    </AuthCard>
  );
}
