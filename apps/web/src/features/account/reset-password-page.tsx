import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { useEffect, useState, type FormEvent } from 'react';
import { AuthCard, Field, FormMessage, NoAccounts, SubmitButton } from './auth-ui.tsx';
import { accountErrorMessage, PASSWORD_MIN_LENGTH } from './messages.ts';
import { useAccount } from './use-account.ts';

/**
 * Forgotten passwords. Without a token: ask for the address and send a link. With the link's
 * token (`/reset-password?token=…`): choose a new password, which signs out every other session.
 */
export function ResetPasswordPage() {
  const search = useSearch({ from: '/reset-password' });
  // Kept from the first render: the token is then taken out of the address bar and history.
  const [token] = useState(search.token);
  const { account } = useAccount();
  const navigate = useNavigate();

  useEffect(() => {
    if (token !== undefined) void navigate({ to: '/reset-password', search: {}, replace: true });
  }, [token, navigate]);

  if (account === null) return <NoAccounts />;
  return token === undefined ? <RequestLink /> : <ChooseNewPassword token={token} />;
}

function RequestLink() {
  const { account } = useAccount();
  const [email, setEmail] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (pending || account === null) return;
    setPending(true);
    setError(null);
    try {
      await account.requestPasswordReset(email.trim());
      setSent(true);
    } catch (failure) {
      setError(accountErrorMessage(failure));
    } finally {
      setPending(false);
    }
  }

  return (
    <AuthCard
      title="Reset your password"
      intro="Enter your account’s email and we’ll send a link to choose a new password."
    >
      <form className="space-y-4" noValidate onSubmit={(event) => void submit(event)}>
        {error !== null && <FormMessage tone="error">{error}</FormMessage>}
        {sent && (
          <FormMessage tone="info">
            If an account uses that address, a link is on its way. It works for 1 hour.
          </FormMessage>
        )}
        <Field
          label="Email"
          type="email"
          name="email"
          autoComplete="email"
          required
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
        <SubmitButton pending={pending} pendingLabel="Sending…">
          Send link
        </SubmitButton>
      </form>
      <p className="mt-6 text-sm text-muted">
        Remembered it?{' '}
        <Link
          to="/sign-in"
          search={{}}
          className="font-medium text-accent-strong underline-offset-4 hover:underline"
        >
          Sign in
        </Link>
      </p>
    </AuthCard>
  );
}

function ChooseNewPassword({ token }: { token: string }) {
  const { account } = useAccount();
  const navigate = useNavigate();
  const [password, setPassword] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (pending || account === null) return;
    if (password.length < PASSWORD_MIN_LENGTH) {
      setProblem(`Use at least ${String(PASSWORD_MIN_LENGTH)} characters.`);
      return;
    }
    setProblem(null);
    setPending(true);
    setError(null);
    try {
      await account.resetPassword(token, password);
      await navigate({ to: '/' });
    } catch (failure) {
      setError(accountErrorMessage(failure));
      setPending(false);
    }
  }

  return (
    <AuthCard
      title="Choose a new password"
      intro="This signs you out on your other devices; sign in there again with the new password."
    >
      <form className="space-y-4" noValidate onSubmit={(event) => void submit(event)}>
        {error !== null && <FormMessage tone="error">{error}</FormMessage>}
        <Field
          label="New password"
          type="password"
          name="password"
          autoComplete="new-password"
          minLength={PASSWORD_MIN_LENGTH}
          maxLength={256}
          required
          hint={`At least ${String(PASSWORD_MIN_LENGTH)} characters.`}
          value={password}
          error={problem}
          onChange={(event) => setPassword(event.target.value)}
        />
        <SubmitButton pending={pending} pendingLabel="Saving…">
          Save password and sign in
        </SubmitButton>
      </form>
    </AuthCard>
  );
}
