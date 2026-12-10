import { useId, type InputHTMLAttributes, type ReactNode } from 'react';

/** The centred card every account page sits in. */
export function AuthCard({
  title,
  intro,
  children,
}: {
  title: string;
  intro?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section
      aria-labelledby="auth-title"
      className="kp-enter mx-auto w-full max-w-md rounded-2xl border border-line bg-surface/90 p-6 shadow-lift backdrop-blur sm:p-8"
    >
      <h1 id="auth-title" className="font-display text-3xl font-semibold tracking-tight">
        {title}
      </h1>
      {intro !== undefined && <p className="mt-2 leading-relaxed text-muted">{intro}</p>}
      <div className="mt-6">{children}</div>
    </section>
  );
}

/** A labelled input with an optional hint and error, both tied to it for screen readers. */
export function Field({
  label,
  hint,
  error,
  ...input
}: {
  label: string;
  hint?: string;
  error?: string | null;
} & InputHTMLAttributes<HTMLInputElement>) {
  const id = useId();
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const describedBy = [hint === undefined ? null : hintId, error ? errorId : null]
    .filter((part) => part !== null)
    .join(' ');
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-medium">
        {label}
      </label>
      <input
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy === '' ? undefined : describedBy}
        className="w-full rounded-xl border border-line bg-raised px-3.5 py-2.5 text-[15px] text-ink shadow-soft transition-colors duration-150 ease-out placeholder:text-muted/70 hover:border-muted/40 aria-[invalid=true]:border-danger"
        {...input}
      />
      {hint !== undefined && (
        <p id={hintId} className="text-xs text-muted">
          {hint}
        </p>
      )}
      {error ? (
        <p id={errorId} className="text-xs font-medium text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** The form's main button; it says what is happening while the request runs. */
export function SubmitButton({
  pending,
  pendingLabel,
  children,
}: {
  pending: boolean;
  pendingLabel: string;
  children: ReactNode;
}) {
  return (
    <button
      type="submit"
      aria-disabled={pending}
      className="kp-press inline-flex w-full items-center justify-center gap-2 rounded-xl bg-ink px-5 py-3 font-medium text-canvas shadow-lift aria-disabled:cursor-progress aria-disabled:opacity-70"
    >
      {pending ? pendingLabel : children}
    </button>
  );
}

/** A form-level message: errors interrupt (alert), confirmations are polite (status). */
export function FormMessage({ tone, children }: { tone: 'error' | 'info'; children: ReactNode }) {
  return (
    <p
      role={tone === 'error' ? 'alert' : 'status'}
      className={`kp-enter rounded-xl border px-3.5 py-2.5 text-sm leading-relaxed ${
        tone === 'error'
          ? 'border-danger/40 bg-danger/10 text-danger'
          : 'border-line bg-accent-soft text-ink'
      }`}
    >
      {children}
    </p>
  );
}

/** "Continue with Google": a link, since it leaves the app for Google and comes back. */
export function GoogleButton({ href }: { href: string }) {
  return (
    <a
      href={href}
      className="kp-press inline-flex w-full items-center justify-center gap-3 rounded-xl border border-line bg-raised px-5 py-3 font-medium text-ink shadow-soft hover:shadow-lift"
    >
      <svg viewBox="0 0 48 48" aria-hidden="true" className="size-5">
        <path
          fill="#EA4335"
          d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.6 5.4 2.6 13.3l7.9 6.1C12.4 13.7 17.7 9.5 24 9.5z"
        />
        <path
          fill="#4285F4"
          d="M46.1 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.4c-.5 2.9-2.2 5.3-4.6 6.9l7.4 5.7c4.3-4 6.9-9.9 6.9-17.1z"
        />
        <path
          fill="#FBBC05"
          d="M10.5 28.6c-.5-1.4-.8-3-.8-4.6s.3-3.2.8-4.6l-7.9-6.1C.9 16.6 0 20.2 0 24s.9 7.4 2.6 10.7l7.9-6.1z"
        />
        <path
          fill="#34A853"
          d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.4-5.7c-2.1 1.4-4.8 2.3-8.5 2.3-6.3 0-11.6-4.2-13.5-10l-7.9 6.1C6.6 42.6 14.6 48 24 48z"
        />
      </svg>
      Continue with Google
    </a>
  );
}

/** A thin rule with a word in the middle ("or"). */
export function Divider({ label }: { label: string }) {
  return (
    <div className="my-5 flex items-center gap-3 text-xs uppercase tracking-widest text-muted">
      <span aria-hidden="true" className="h-px flex-1 bg-line" />
      {label}
      <span aria-hidden="true" className="h-px flex-1 bg-line" />
    </div>
  );
}

/** Shown on account pages when the build has no sync server (accounts live there). */
export function NoAccounts() {
  return (
    <AuthCard
      title="Accounts aren’t available in this build"
      intro="This build has no sync server, so it runs local-only: your notes stay in this browser."
    >
      <a href="/" className="font-medium text-accent-strong underline-offset-4 hover:underline">
        Back to the start page
      </a>
    </AuthCard>
  );
}
