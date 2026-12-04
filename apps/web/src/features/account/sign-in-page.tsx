import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { useState, type FormEvent } from 'react';
import {
  AuthCard,
  Divider,
  Field,
  FormMessage,
  GoogleButton,
  NoAccounts,
  SubmitButton,
} from './auth-ui.tsx';
import { accountErrorMessage } from './messages.ts';
import { safeNext, useAccount } from './use-account.ts';

export function SignInPage() {
  const { next, error: googleError } = useSearch({ from: '/sign-in' });
  const { account, state } = useAccount();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(
    googleError === 'google' ? 'Google sign-in didn’t finish. Try again, or use your email.' : null,
  );

  if (account === null || state === null) return <NoAccounts />;
  const target = safeNext(next);

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (pending || account === null) return;
    setPending(true);
    setError(null);
    try {
      await account.signIn({ email, password });
      await navigate({ to: target });
    } catch (failure) {
      setError(accountErrorMessage(failure));
      setPending(false);
    }
  }

  return (
    <AuthCard
      title="Sign in"
      intro="Sign in to sync your workspaces across devices. Notes on this device stay here either way."
    >
      {state.status === 'signed-in' && state.user !== null && (
        <div className="mb-5">
          <FormMessage tone="info">
            You’re signed in as {state.user.email}.{' '}
            <Link to="/" className="font-medium underline underline-offset-4">
              Go to the start page
            </Link>
          </FormMessage>
        </div>
      )}
      {state.google && (
        <>
          <GoogleButton href={account.googleStartUrl(target)} />
          <Divider label="or" />
        </>
      )}
      <form className="space-y-4" noValidate onSubmit={(event) => void submit(event)}>
        {error !== null && <FormMessage tone="error">{error}</FormMessage>}
        <Field
          label="Email"
          type="email"
          name="email"
          autoComplete="email"
          required
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
        <Field
          label="Password"
          type="password"
          name="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
        <SubmitButton pending={pending} pendingLabel="Signing in…">
          Sign in
        </SubmitButton>
      </form>
      <div className="mt-6 flex flex-wrap justify-between gap-3 text-sm">
        <Link
          to="/sign-up"
          search={next === undefined ? {} : { next }}
          className="font-medium text-accent-strong underline-offset-4 hover:underline"
        >
          Create an account
        </Link>
        <Link
          to="/reset-password"
          search={{}}
          className="text-muted underline-offset-4 hover:text-ink hover:underline"
        >
          Forgot your password?
        </Link>
      </div>
    </AuthCard>
  );
}
