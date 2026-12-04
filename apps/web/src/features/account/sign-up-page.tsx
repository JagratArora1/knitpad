import { Link, useSearch } from '@tanstack/react-router';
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
import { accountErrorMessage, PASSWORD_MIN_LENGTH } from './messages.ts';
import { safeNext, useAccount } from './use-account.ts';

interface Problems {
  name?: string;
  email?: string;
  password?: string;
}

/** The same rules the server applies, checked first so the person hears about them sooner. */
function check(name: string, email: string, password: string): Problems {
  const problems: Problems = {};
  if (name.trim() === '') problems.name = 'Enter the name others will see.';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) problems.email = 'Enter an email address.';
  if (password.length < PASSWORD_MIN_LENGTH) {
    problems.password = `Use at least ${String(PASSWORD_MIN_LENGTH)} characters.`;
  }
  return problems;
}

export function SignUpPage() {
  const { next } = useSearch({ from: '/sign-up' });
  const { account, state } = useAccount();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [problems, setProblems] = useState<Problems>({});
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [resent, setResent] = useState(false);

  if (account === null || state === null) return <NoAccounts />;

  async function send(): Promise<void> {
    if (account === null) return;
    await account.signUp({ name: name.trim(), email: email.trim(), password });
  }

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (pending) return;
    const found = check(name, email, password);
    setProblems(found);
    if (Object.keys(found).length > 0) return;
    setPending(true);
    setError(null);
    try {
      await send();
      setSentTo(email.trim());
    } catch (failure) {
      setError(accountErrorMessage(failure));
    } finally {
      setPending(false);
    }
  }

  async function resend(): Promise<void> {
    setError(null);
    try {
      await send();
      setResent(true);
    } catch (failure) {
      setError(accountErrorMessage(failure));
    }
  }

  if (sentTo !== null) {
    return (
      <AuthCard
        title="Check your email"
        intro={
          <>
            We sent a link to <span className="font-medium text-ink">{sentTo}</span>. Open it to
            finish creating your account; it works for 24 hours.
          </>
        }
      >
        <div className="space-y-4">
          {error !== null && <FormMessage tone="error">{error}</FormMessage>}
          {resent && <FormMessage tone="info">Sent again. Check your spam folder too.</FormMessage>}
          <div className="flex flex-wrap gap-3 text-sm">
            <button
              type="button"
              onClick={() => void resend()}
              className="kp-press rounded-xl border border-line bg-raised px-4 py-2 font-medium shadow-soft hover:shadow-lift"
            >
              Send it again
            </button>
            <button
              type="button"
              onClick={() => {
                setSentTo(null);
                setResent(false);
              }}
              className="rounded-xl px-4 py-2 text-muted underline-offset-4 hover:text-ink hover:underline"
            >
              Use a different email
            </button>
          </div>
        </div>
      </AuthCard>
    );
  }

  return (
    <AuthCard
      title="Create an account"
      intro="An account syncs your workspaces between devices and, soon, lets you share them. Without one, knitpad works on this device."
    >
      {state.google && (
        <>
          <GoogleButton href={account.googleStartUrl(safeNext(next))} />
          <Divider label="or" />
        </>
      )}
      <form className="space-y-4" noValidate onSubmit={(event) => void submit(event)}>
        {error !== null && <FormMessage tone="error">{error}</FormMessage>}
        <Field
          label="Name"
          name="name"
          autoComplete="name"
          maxLength={80}
          required
          value={name}
          error={problems.name ?? null}
          onChange={(event) => setName(event.target.value)}
        />
        <Field
          label="Email"
          type="email"
          name="email"
          autoComplete="email"
          required
          value={email}
          error={problems.email ?? null}
          onChange={(event) => setEmail(event.target.value)}
        />
        <Field
          label="Password"
          type="password"
          name="password"
          autoComplete="new-password"
          minLength={PASSWORD_MIN_LENGTH}
          maxLength={256}
          required
          hint={`At least ${String(PASSWORD_MIN_LENGTH)} characters. A short sentence works well.`}
          value={password}
          error={problems.password ?? null}
          onChange={(event) => setPassword(event.target.value)}
        />
        <SubmitButton pending={pending} pendingLabel="Creating your account…">
          Create account
        </SubmitButton>
      </form>
      <p className="mt-6 text-sm text-muted">
        Already have an account?{' '}
        <Link
          to="/sign-in"
          search={next === undefined ? {} : { next }}
          className="font-medium text-accent-strong underline-offset-4 hover:underline"
        >
          Sign in
        </Link>
      </p>
    </AuthCard>
  );
}
