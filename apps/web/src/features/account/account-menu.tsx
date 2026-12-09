import { Link, useLocation, useRouteContext } from '@tanstack/react-router';
import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import { clearDevice, signOutAndClear } from '../../lib/local-store/clear-device.ts';
import type { SyncState } from '../../lib/sync/sync-client.ts';

const NO_SYNC = {
  subscribe: () => () => undefined,
  getSnapshot: (): SyncState | null => null,
};
import { accountIdentity } from '../../lib/sync/identity.ts';
import { initials } from './initials.ts';
import { accountErrorMessage } from './messages.ts';
import { useAccount } from './use-account.ts';

/**
 * The header's account control (M4): "Sign in" when signed out; signed in, a button with the
 * person's avatar that opens a small panel (a disclosure) with their address, "Sign out", "Sign out
 * and clear this device" and "Delete account" (D63), the last two behind a confirmation.
 * Nothing shows in local-only builds, or before the account state is known.
 */
export function AccountMenu() {
  const { account, state } = useAccount();
  const { localStore, sync, restart } = useRouteContext({ from: '__root__' });
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<'clear' | 'delete' | null>(null);
  const [clearing, setClearing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [typedEmail, setTypedEmail] = useState('');
  const [alsoClear, setAlsoClear] = useState(false);
  const syncSource = sync?.status ?? NO_SYNC;
  const syncState = useSyncExternalStore(
    syncSource.subscribe,
    syncSource.getSnapshot,
    syncSource.getSnapshot,
  );
  const panelId = useId();
  const container = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const confirmField = useRef<HTMLInputElement>(null);

  // Opening the delete confirmation moves focus to the field it asks for.
  useEffect(() => {
    if (confirming === 'delete') confirmField.current?.focus();
  }, [confirming]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return;
      setOpen(false);
      setConfirming(null);
      button.current?.focus();
    };
    const onPointer = (event: PointerEvent): void => {
      if (!container.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPointer);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onPointer);
    };
  }, [open]);

  if (account === null || state === null || state.status === 'unknown') return null;

  if (state.user === null) {
    const onAccountPage = /^\/(sign-in|sign-up|verify-email|reset-password)/.test(pathname);
    return (
      <Link
        to="/sign-in"
        search={onAccountPage ? {} : { next: pathname }}
        className="kp-press shrink-0 whitespace-nowrap rounded-xl border border-line bg-surface/80 px-3 py-1.5 text-sm font-medium shadow-soft hover:shadow-lift"
      >
        Sign in
      </Link>
    );
  }

  const user = state.user;
  const identity = accountIdentity(user);

  async function clearThisDevice(): Promise<void> {
    if (account === null || clearing) return;
    setClearing(true);
    setError(null);
    try {
      await signOutAndClear({ account, localStore, sync });
      restart();
    } catch (failure) {
      setError(accountErrorMessage(failure));
      setClearing(false);
    }
  }

  function confirm(next: 'clear' | 'delete' | null): void {
    setConfirming(next);
    setError(null);
    setTypedEmail('');
    setAlsoClear(false);
  }

  async function deleteAccount(): Promise<void> {
    if (account === null || deleting) return;
    if (typedEmail.trim().toLowerCase() !== user.email.toLowerCase()) {
      setError('Type your email address exactly as it appears above.');
      return;
    }
    setDeleting(true);
    setError(null);
    try {
      await account.deleteAccount(typedEmail.trim());
    } catch (failure) {
      setError(accountErrorMessage(failure));
      setDeleting(false);
      return;
    }
    if (!alsoClear) {
      // Signed out now: the header shows "Sign in" in place of this menu.
      setDeleting(false);
      confirm(null);
      setOpen(false);
      return;
    }
    try {
      await clearDevice({ localStore, sync });
    } finally {
      restart();
    }
  }

  async function signOut(): Promise<void> {
    if (account === null) return;
    setError(null);
    try {
      await account.signOut();
      setOpen(false);
    } catch (failure) {
      setError(accountErrorMessage(failure));
    }
  }

  return (
    <div ref={container} className="relative">
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        // Contains the visible name (label in name); two inline spans lose their space in some engines.
        aria-label={`Account: ${user.name}`}
        onClick={() => setOpen((value) => !value)}
        className="kp-press flex items-center gap-2 rounded-full border border-line bg-surface/80 py-1 pl-1 pr-1 text-sm font-medium shadow-soft hover:shadow-lift sm:pr-3"
      >
        {/* The initials are generated content: a decorative avatar, not text, so the button's
            visible text is the name its label contains (WCAG 2.5.3, axe; D61). */}
        <span
          aria-hidden="true"
          data-initials={initials(user.name)}
          className="grid size-7 place-items-center rounded-full text-[11px] font-semibold text-white before:content-[attr(data-initials)]"
          style={{ backgroundColor: identity.color }}
        />
        <span className="hidden max-w-40 truncate sm:inline">{user.name}</span>
      </button>
      {open && (
        <div
          id={panelId}
          className="kp-enter absolute right-0 top-full z-40 mt-2 w-72 rounded-2xl border border-line bg-surface p-4 shadow-lift"
        >
          <p className="truncate font-medium">{user.name}</p>
          <p className="truncate text-sm text-muted">{user.email}</p>
          {state.offline && (
            <p className="mt-3 text-xs text-muted">
              Offline: showing what this device last knew about your account.
            </p>
          )}
          {error !== null && (
            <p role="alert" className="mt-3 text-xs text-danger">
              {error}
            </p>
          )}
          {confirming === 'delete' ? (
            <form
              className="mt-4 space-y-3"
              aria-labelledby={`${panelId}-delete`}
              onSubmit={(event) => {
                event.preventDefault();
                void deleteAccount();
              }}
            >
              <p id={`${panelId}-delete`} className="text-sm font-semibold">
                Delete your account?
              </p>
              <p className="text-xs leading-relaxed text-muted">
                This deletes your account and, from the server, every workspace you published, with
                its notes, boards and history. Anyone you shared them with loses access. It
                can&apos;t be undone.
              </p>
              <div className="space-y-1.5">
                <label htmlFor={`${panelId}-confirm`} className="block text-xs font-medium">
                  Type your email to confirm
                </label>
                <input
                  ref={confirmField}
                  id={`${panelId}-confirm`}
                  type="email"
                  autoComplete="off"
                  spellCheck={false}
                  value={typedEmail}
                  onChange={(event) => setTypedEmail(event.target.value)}
                  className="w-full rounded-xl border border-line bg-raised px-3 py-2 text-sm text-ink shadow-soft hover:border-muted/40"
                />
              </div>
              <label className="flex items-start gap-2 text-xs leading-relaxed text-muted">
                <input
                  type="checkbox"
                  checked={alsoClear}
                  onChange={(event) => setAlsoClear(event.target.checked)}
                  className="mt-0.5 accent-danger"
                />
                Also delete the notes and boards stored in this browser
              </label>
              <div className="flex gap-2">
                <button
                  type="submit"
                  aria-disabled={deleting}
                  className="kp-press flex-1 rounded-xl bg-danger px-3 py-2 text-sm font-medium text-white aria-disabled:opacity-70"
                >
                  {deleting ? 'Deleting…' : 'Delete account'}
                </button>
                <button
                  type="button"
                  onClick={() => confirm(null)}
                  className="rounded-xl px-3 py-2 text-sm text-muted hover:text-ink"
                >
                  Cancel
                </button>
              </div>
            </form>
          ) : confirming === 'clear' ? (
            <div className="mt-4 space-y-3" role="group" aria-labelledby={`${panelId}-clear`}>
              <p id={`${panelId}-clear`} className="text-sm font-semibold">
                Clear this device?
              </p>
              <p className="text-xs leading-relaxed text-muted">
                This signs you out and deletes every note and board stored in this browser,
                including workspaces you haven&apos;t published. Published workspaces stay in your
                account.
              </p>
              {(syncState?.unsynced ?? 0) > 0 && (
                <p className="text-xs font-medium text-danger">
                  Some changes haven&apos;t reached the server yet and will be lost.
                </p>
              )}
              <div className="flex gap-2">
                <button
                  type="button"
                  aria-disabled={clearing}
                  onClick={() => void clearThisDevice()}
                  className="kp-press flex-1 rounded-xl bg-danger px-3 py-2 text-sm font-medium text-white aria-disabled:opacity-70"
                >
                  {clearing ? 'Clearing…' : 'Sign out and clear'}
                </button>
                <button
                  type="button"
                  onClick={() => confirm(null)}
                  className="rounded-xl px-3 py-2 text-sm text-muted hover:text-ink"
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <>
              <button
                type="button"
                onClick={() => void signOut()}
                className="kp-press mt-4 w-full rounded-xl border border-line bg-raised px-4 py-2 text-sm font-medium hover:shadow-soft"
              >
                Sign out
              </button>
              <p className="mt-2 text-xs leading-relaxed text-muted">
                Notes stay on this device after you sign out; they stop syncing.
              </p>
              <button
                type="button"
                onClick={() => confirm('clear')}
                className="mt-3 w-full rounded-xl px-4 py-2 text-sm font-medium text-danger hover:bg-danger/10"
              >
                Sign out and clear this device…
              </button>
              <button
                type="button"
                onClick={() => confirm('delete')}
                className="mt-1 w-full rounded-xl px-4 py-2 text-sm font-medium text-danger hover:bg-danger/10"
              >
                Delete account…
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
