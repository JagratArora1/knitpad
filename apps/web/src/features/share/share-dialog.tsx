import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import type { ShareLinkInfo } from '../../lib/account/account-api.ts';
import type { AccountStore } from '../../lib/account/account-store.ts';
import { accountErrorMessage } from '../account/messages.ts';

type Expiry = 'never' | '1' | '7' | '30';

const DATE = new Intl.DateTimeFormat(undefined, {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});

function describe(link: ShareLinkInfo): string {
  const can = link.permission === 'edit' ? 'Can edit' : 'Can view';
  return link.expiresAt === null
    ? `${can}, no expiry`
    : `${can}, until ${DATE.format(new Date(link.expiresAt))}`;
}

/**
 * The share dialog (M4, D50): create view or edit links with an optional expiry, copy the new link,
 * and revoke links. A native modal `<dialog>`: the page behind is inert (so focus stays inside), and
 * Escape closes it; focus then returns to the Share button.
 */
export function ShareDialog({
  account,
  workspaceId,
  open,
  onClose,
}: {
  account: AccountStore;
  workspaceId: string;
  open: boolean;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const introId = useId();
  const [permission, setPermission] = useState<'view' | 'edit'>('view');
  const [expiry, setExpiry] = useState<Expiry>('never');
  const [links, setLinks] = useState<ShareLinkInfo[] | null>(null);
  const [created, setCreated] = useState<{ url: string; description: string } | null>(null);
  const [status, setStatus] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    const node = dialog.current;
    if (node === null) return;
    if (open && !node.open) node.showModal();
    if (!open && node.open) node.close();
  }, [open]);

  // The working links, loaded each time the dialog opens.
  useEffect(() => {
    if (!open) return undefined;
    let current = true;
    account.listShareLinks(workspaceId).then(
      (loaded) => {
        if (current) setLinks(loaded);
      },
      (failure: unknown) => {
        if (current) setError(accountErrorMessage(failure));
      },
    );
    return () => {
      current = false;
    };
  }, [account, workspaceId, open]);

  async function create(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setError(null);
    try {
      const result = await account.createShareLink(workspaceId, {
        permission,
        expiresInDays: expiry === 'never' ? null : (Number(expiry) as 1 | 7 | 30),
      });
      setCreated({ url: result.url, description: describe(result.link) });
      setLinks((previous) => [...(previous ?? []), result.link]);
      setStatus('Link created. Copy it and send it to the people you want to share with.');
    } catch (failure) {
      setError(accountErrorMessage(failure));
    } finally {
      setPending(false);
    }
  }

  async function copy(url: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(url);
      setStatus('Link copied.');
    } catch {
      setStatus('Couldn’t copy: select the link and copy it yourself.');
    }
  }

  async function revoke(link: ShareLinkInfo): Promise<void> {
    setError(null);
    try {
      await account.revokeShareLink(workspaceId, link.id);
      setLinks((previous) => (previous ?? []).filter((item) => item.id !== link.id));
      setStatus(`Revoked: ${describe(link)}. Anyone using it loses access now.`);
    } catch (failure) {
      setError(accountErrorMessage(failure));
    }
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      aria-describedby={introId}
      onClose={onClose}
      className="kp-dialog m-auto w-[min(32rem,calc(100vw-2rem))] rounded-2xl border border-line bg-surface p-0 text-ink shadow-lift backdrop:bg-ink/40 backdrop:backdrop-blur-sm"
    >
      <div className="space-y-5 p-6">
        <header className="space-y-2">
          <h2 id={titleId} className="font-display text-2xl font-semibold tracking-tight">
            Share this workspace
          </h2>
          <p id={introId} className="text-sm leading-relaxed text-muted">
            Anyone with a link can open every note and board in this workspace, no account needed.
            Revoke a link to cut off everyone using it, at once.
          </p>
        </header>

        <form className="space-y-4" onSubmit={(event) => void create(event)}>
          <fieldset className="space-y-2">
            <legend className="mb-1 text-sm font-medium">People with the link can</legend>
            <div className="flex flex-wrap gap-2">
              {(['view', 'edit'] as const).map((value) => (
                <label
                  key={value}
                  className="flex cursor-pointer items-center gap-2 rounded-xl border border-line bg-raised px-3 py-2 text-sm has-[:checked]:border-accent-strong has-[:checked]:bg-accent-soft"
                >
                  <input
                    type="radio"
                    name="permission"
                    value={value}
                    checked={permission === value}
                    onChange={() => setPermission(value)}
                    className="accent-[var(--kp-accent-strong)]"
                  />
                  {value === 'view' ? 'View' : 'Edit'}
                </label>
              ))}
            </div>
          </fieldset>
          <div className="flex flex-wrap items-end gap-3">
            <label className="space-y-1.5 text-sm font-medium">
              <span className="block">Link expires</span>
              <select
                value={expiry}
                onChange={(event) => setExpiry(event.target.value as Expiry)}
                className="rounded-xl border border-line bg-raised px-3 py-2 text-sm font-normal"
              >
                <option value="never">Never</option>
                <option value="1">After 1 day</option>
                <option value="7">After 7 days</option>
                <option value="30">After 30 days</option>
              </select>
            </label>
            <button
              type="submit"
              aria-disabled={pending}
              className="kp-press rounded-xl bg-ink px-4 py-2 text-sm font-medium text-canvas shadow-soft aria-disabled:opacity-70"
            >
              {pending ? 'Creating…' : 'Create link'}
            </button>
          </div>
        </form>

        {created !== null && (
          <div className="kp-enter space-y-2 rounded-xl border border-line bg-accent-soft/60 p-3">
            <label htmlFor={`${titleId}-url`} className="block text-sm font-medium">
              New link ({created.description})
            </label>
            <div className="flex gap-2">
              <input
                id={`${titleId}-url`}
                readOnly
                value={created.url}
                onFocus={(event) => event.target.select()}
                className="min-w-0 flex-1 rounded-xl border border-line bg-surface px-3 py-2 font-mono text-xs"
              />
              <button
                type="button"
                onClick={() => void copy(created.url)}
                className="kp-press rounded-xl border border-line bg-surface px-3 py-2 text-sm font-medium shadow-soft"
              >
                Copy link
              </button>
            </div>
          </div>
        )}

        <section aria-labelledby={`${titleId}-links`} className="space-y-2">
          <h3 id={`${titleId}-links`} className="text-sm font-semibold">
            Working links
          </h3>
          {links === null ? (
            <p className="text-sm text-muted">Loading…</p>
          ) : links.length === 0 ? (
            <p className="text-sm text-muted">No links yet.</p>
          ) : (
            <ul className="space-y-1.5">
              {links.map((link) => (
                <li
                  key={link.id}
                  className="kp-enter flex items-center justify-between gap-3 rounded-xl border border-line px-3 py-2 text-sm"
                >
                  <span>{describe(link)}</span>
                  <button
                    type="button"
                    aria-label={`Revoke link: ${describe(link)}`}
                    onClick={() => void revoke(link)}
                    className="kp-press rounded-lg px-2.5 py-1 text-xs font-medium text-danger hover:bg-danger/10"
                  >
                    Revoke
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <p role="status" className="min-h-5 text-sm text-muted">
          {status}
        </p>
        {error !== null && (
          <p role="alert" className="text-sm font-medium text-danger">
            {error}
          </p>
        )}

        <div className="flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="kp-press rounded-xl border border-line bg-raised px-4 py-2 text-sm font-medium"
          >
            Done
          </button>
        </div>
      </div>
    </dialog>
  );
}
