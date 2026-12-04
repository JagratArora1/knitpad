import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import type { AccountStore } from '../../lib/account/account-store.ts';
import { AuthCard, FormMessage, NoAccounts } from './auth-ui.tsx';
import { accountErrorMessage } from './messages.ts';
import { useAccount } from './use-account.ts';

/**
 * A link works once, and React StrictMode runs effects twice in development: every use of a
 * token shares one request.
 */
const attempts = new Map<string, Promise<void>>();
function verifyOnce(account: AccountStore, token: string): Promise<void> {
  let attempt = attempts.get(token);
  if (attempt === undefined) {
    attempt = account.verifyEmail(token);
    attempts.set(token, attempt);
  }
  return attempt;
}

type Outcome = { status: 'working' } | { status: 'done' } | { status: 'failed'; message: string };

/** Where the confirmation link in the sign-up email lands (`/verify-email?token=…`). */
export function VerifyEmailPage() {
  const search = useSearch({ from: '/verify-email' });
  // Kept from the first render: the token is then taken out of the address bar and history.
  const [token] = useState(search.token);
  const { account } = useAccount();
  const navigate = useNavigate();
  const [outcome, setOutcome] = useState<Outcome>(
    token === undefined
      ? {
          status: 'failed',
          message: 'This link is incomplete. Open the link from the email again.',
        }
      : { status: 'working' },
  );

  useEffect(() => {
    if (token === undefined || account === null) return undefined;
    let current = true;
    void navigate({ to: '/verify-email', search: {}, replace: true });
    verifyOnce(account, token).then(
      () => {
        if (current) setOutcome({ status: 'done' });
      },
      (error: unknown) => {
        if (current) setOutcome({ status: 'failed', message: accountErrorMessage(error) });
      },
    );
    return () => {
      current = false;
    };
  }, [account, token, navigate]);

  if (account === null) return <NoAccounts />;

  if (outcome.status === 'working') {
    return (
      <AuthCard title="Confirming your email…">
        <p role="status" className="text-muted">
          One moment.
        </p>
      </AuthCard>
    );
  }
  if (outcome.status === 'done') {
    return (
      <AuthCard title="You’re in" intro="Your email is confirmed and you’re signed in.">
        <FormMessage tone="info">
          Open a workspace and choose Publish to sync it to your account.
        </FormMessage>
        <Link
          to="/"
          className="kp-press mt-5 inline-flex items-center gap-2 rounded-xl bg-ink px-5 py-3 font-medium text-canvas shadow-lift"
        >
          Go to the start page
        </Link>
      </AuthCard>
    );
  }
  return (
    <AuthCard title="This link didn’t work">
      <FormMessage tone="error">{outcome.message}</FormMessage>
      <p className="mt-5 text-sm text-muted">
        Links work once and for 24 hours.{' '}
        <Link
          to="/sign-up"
          search={{}}
          className="font-medium text-accent-strong underline-offset-4 hover:underline"
        >
          Sign up again
        </Link>{' '}
        to get a new one, or{' '}
        <Link
          to="/sign-in"
          search={{}}
          className="font-medium text-accent-strong underline-offset-4 hover:underline"
        >
          sign in
        </Link>{' '}
        if you already confirmed it.
      </p>
    </AuthCard>
  );
}
