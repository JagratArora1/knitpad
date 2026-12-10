import { MAX_VERSION_LABEL_LENGTH, type VersionInfo } from '@knitpad/shared';
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { HistoryIcon } from '../../components/undo-redo-icons.tsx';
import { VersionRequestError, type VersionSource } from '../../lib/versions/version-source.ts';

type What = 'note' | 'board';

const WHEN = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

function versionName(version: VersionInfo): string {
  return version.kind === 'named' && version.label !== null ? version.label : 'Automatic';
}

function errorMessage(error: unknown, what: What): string {
  const code = error instanceof VersionRequestError ? error.code : 'failed';
  switch (code) {
    case 'offline':
      return 'Version history needs the sync server. Try again when you’re back online.';
    case 'timeout':
      return 'The sync server didn’t answer. Try again.';
    case 'read-only':
      return `You can view this ${what}, so you can’t name versions of it.`;
    case 'limit':
      return `This ${what} has as many named versions as it can keep.`;
    case 'invalid':
      return 'Give the version a name.';
    case 'not-found':
      return 'That version is no longer kept.';
    case 'failed':
      return 'Something went wrong with version history. Try again.';
  }
}

/**
 * Version history for a note or board (M5, D55): a History button that opens a modal dialog with
 * the versions (newest first), a form to name the current state, a read-only preview of the chosen
 * version, and restore, which asks first. Viewers can look but not name or restore. Restoring
 * closes the dialog and says how to take it back (it is one undo step).
 */
/** How long after the dialog closes the restore message appears (D67). */
const ANNOUNCE_AFTER_FOCUS_MS = 500;

export function VersionHistory({
  source,
  what,
  readOnly,
  preview,
  restore,
}: {
  /** Null until the document is open. */
  source: VersionSource | null;
  what: What;
  readOnly: boolean;
  /** The version, shown read-only (or a note that it can't be). */
  preview: (state: Uint8Array) => ReactNode;
  /** Restores the version as a forward edit; false if it couldn't be. */
  restore: (state: Uint8Array) => boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState('');
  // Shown a moment after the dialog has closed: NVDA cancels speech when focus moves, so a message
  // set together with the close, or on its close event, was never spoken (the NVDA pass, D67).
  const pendingMessage = useRef<string | null>(null);

  useEffect(() => {
    const node = dialog.current;
    if (node === null) return;
    if (open && !node.open) node.showModal();
    if (!open && node.open) node.close();
  }, [open]);

  return (
    <div className="flex flex-wrap items-center gap-3">
      <button
        type="button"
        aria-haspopup="dialog"
        aria-disabled={source === null ? true : undefined}
        onClick={() => {
          if (source === null) return;
          setMessage('');
          setOpen(true);
        }}
        className="kp-press inline-flex items-center gap-2 rounded-xl border border-line bg-surface/85 px-3 py-2 text-sm font-medium text-muted shadow-soft hover:text-ink aria-disabled:opacity-50"
      >
        <HistoryIcon />
        History
      </button>
      <p role="status" className="text-sm text-muted">
        {message}
      </p>
      <dialog
        ref={dialog}
        aria-labelledby={titleId}
        onClose={() => {
          setOpen(false);
          const text = pendingMessage.current;
          pendingMessage.current = null;
          if (text !== null) window.setTimeout(() => setMessage(text), ANNOUNCE_AFTER_FOCUS_MS);
        }}
        className="kp-dialog m-auto w-[min(60rem,calc(100vw-2rem))] rounded-2xl border border-line bg-surface p-0 text-ink shadow-lift backdrop:bg-ink/40 backdrop:backdrop-blur-sm"
      >
        {open && source !== null && (
          <HistoryBody
            source={source}
            what={what}
            readOnly={readOnly}
            titleId={titleId}
            preview={preview}
            onClose={() => setOpen(false)}
            onRestore={(state) => {
              if (!restore(state)) return false;
              pendingMessage.current = 'Version restored. Undo takes it back.';
              setOpen(false);
              return true;
            }}
          />
        )}
      </dialog>
    </div>
  );
}

function HistoryBody({
  source,
  what,
  readOnly,
  titleId,
  preview,
  onClose,
  onRestore,
}: {
  source: VersionSource;
  what: What;
  readOnly: boolean;
  titleId: string;
  preview: (state: Uint8Array) => ReactNode;
  onClose: () => void;
  onRestore: (state: Uint8Array) => boolean;
}) {
  const labelId = useId();
  const [versions, setVersions] = useState<VersionInfo[] | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [selected, setSelected] = useState<VersionInfo | null>(null);
  const [loaded, setLoaded] = useState<{ id: string; state: Uint8Array | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [label, setLabel] = useState('');
  const [naming, setNaming] = useState(false);
  const [status, setStatus] = useState('');
  const latest = useRef<string | null>(null);

  // The list, now and whenever it changes (a version saved here, by the server, or by someone else).
  useEffect(() => {
    let current = true;
    const load = (): void => {
      source.list().then(
        (list) => {
          if (!current) return;
          setVersions(list);
          setListError(null);
        },
        (failure: unknown) => {
          if (current) setListError(errorMessage(failure, what));
        },
      );
    };
    load();
    const stop = source.subscribe(load);
    return () => {
      current = false;
      stop();
    };
  }, [source, what]);

  function choose(version: VersionInfo): void {
    latest.current = version.id;
    setSelected(version);
    setConfirming(false);
    setError(null);
    source.get(version.id).then(
      (state) => {
        if (latest.current === version.id) setLoaded({ id: version.id, state });
      },
      (failure: unknown) => {
        if (latest.current === version.id) setError(errorMessage(failure, what));
      },
    );
  }

  async function name(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (naming) return;
    setNaming(true);
    setError(null);
    try {
      const version = await source.create(label);
      setLabel('');
      setVersions((previous) => [
        version,
        ...(previous ?? []).filter((item) => item.id !== version.id),
      ]);
      setStatus(`Saved “${versionName(version)}”.`);
    } catch (failure) {
      setError(errorMessage(failure, what));
    } finally {
      setNaming(false);
    }
  }

  const state = loaded !== null && loaded.id === selected?.id ? loaded.state : undefined;

  return (
    <div className="space-y-5 p-6">
      <div className="flex items-start justify-between gap-4">
        <div className="space-y-1">
          <h2 id={titleId} className="font-display text-2xl font-semibold tracking-tight">
            Version history
          </h2>
          <p className="text-sm text-muted">
            {readOnly
              ? `Earlier versions of this ${what}.`
              : `Earlier versions of this ${what}. Restoring one changes it for everyone, and Undo takes it back.`}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="kp-press rounded-xl border border-line bg-raised px-3 py-1.5 text-sm font-medium"
        >
          Close
        </button>
      </div>

      {!readOnly && (
        <form onSubmit={(event) => void name(event)} className="flex flex-wrap items-end gap-2">
          <div className="min-w-0 flex-1 space-y-1">
            <label htmlFor={labelId} className="block text-sm font-medium">
              Name this version
            </label>
            <input
              id={labelId}
              type="text"
              value={label}
              maxLength={MAX_VERSION_LABEL_LENGTH}
              placeholder="Before the review"
              onChange={(event) => setLabel(event.target.value)}
              className="w-full rounded-xl border border-line bg-raised px-3 py-2 text-sm placeholder:text-muted/70"
            />
          </div>
          <button
            type="submit"
            aria-disabled={naming ? true : undefined}
            className="kp-press rounded-xl bg-ink px-4 py-2 text-sm font-medium text-canvas shadow-soft aria-disabled:opacity-70"
          >
            Save version
          </button>
        </form>
      )}

      <p role="status" className="sr-only">
        {status}
      </p>
      {error !== null && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}

      <div className="grid gap-4 md:grid-cols-[16rem_1fr]">
        <div className="min-w-0">
          {listError !== null ? (
            <p role="alert" className="text-sm text-danger">
              {listError}
            </p>
          ) : versions === null ? (
            <p role="status" className="text-sm text-muted">
              Loading versions…
            </p>
          ) : versions.length === 0 ? (
            <p className="text-sm text-muted">
              No versions yet. They’re saved as you work{readOnly ? '' : ', or name one above'}.
            </p>
          ) : (
            <ul
              aria-label="Versions"
              className="max-h-[22rem] space-y-1 overflow-y-auto pr-1 md:max-h-[50vh]"
            >
              {versions.map((version) => (
                <li key={version.id} className="kp-enter">
                  <button
                    type="button"
                    aria-pressed={version.id === selected?.id}
                    onClick={() => choose(version)}
                    className="kp-press w-full rounded-xl px-3 py-2 text-left hover:bg-raised aria-pressed:bg-accent-soft"
                  >
                    <span className="block truncate text-sm font-medium text-ink">
                      {versionName(version)}
                    </span>
                    <span className="block text-xs text-muted">
                      <time dateTime={new Date(version.createdAt).toISOString()}>
                        {WHEN.format(new Date(version.createdAt))}
                      </time>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <section
          aria-label="Preview"
          className="min-w-0 space-y-4 rounded-2xl border border-line bg-canvas/60 p-4"
        >
          {selected === null ? (
            <p className="text-sm text-muted">Choose a version to see it here.</p>
          ) : state === undefined ? (
            error === null && (
              <p role="status" className="text-sm text-muted">
                Loading the version…
              </p>
            )
          ) : state === null ? (
            <p className="text-sm text-muted">That version is no longer kept.</p>
          ) : (
            <>
              <div className="max-h-[22rem] overflow-y-auto md:max-h-[45vh]">{preview(state)}</div>
              {!readOnly && (
                <RestoreControls
                  name={versionName(selected)}
                  what={what}
                  confirming={confirming}
                  onAsk={() => setConfirming(true)}
                  onCancel={() => setConfirming(false)}
                  onConfirm={() => {
                    if (!onRestore(state)) setError('This version couldn’t be restored.');
                  }}
                />
              )}
            </>
          )}
        </section>
      </div>
    </div>
  );
}

function RestoreControls({
  name,
  what,
  confirming,
  onAsk,
  onCancel,
  onConfirm,
}: {
  name: string;
  what: What;
  confirming: boolean;
  onAsk: () => void;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const confirm = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (confirming) confirm.current?.focus();
  }, [confirming]);

  if (!confirming) {
    return (
      <button
        type="button"
        onClick={onAsk}
        className="kp-press rounded-xl bg-ink px-4 py-2 text-sm font-medium text-canvas shadow-soft"
      >
        Restore this version
      </button>
    );
  }
  return (
    <div
      role="group"
      aria-label="Confirm restore"
      className="kp-enter space-y-3 rounded-xl border border-line bg-accent-soft/60 p-3"
    >
      <p className="text-sm">
        Restore “{name}”? The {what} changes back to this version for everyone. Undo takes it back.
      </p>
      <div className="flex gap-2">
        <button
          ref={confirm}
          type="button"
          onClick={onConfirm}
          className="kp-press rounded-xl bg-ink px-4 py-2 text-sm font-medium text-canvas shadow-soft"
        >
          Restore
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="kp-press rounded-xl border border-line bg-surface px-4 py-2 text-sm font-medium"
        >
          Cancel
        </button>
      </div>
    </div>
  );
}
