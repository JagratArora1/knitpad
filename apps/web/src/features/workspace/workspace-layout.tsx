import { addDocEntry, createId, ensureWorkspaceMeta } from '@knitpad/shared';
import { Link, Outlet, useNavigate, useParams } from '@tanstack/react-router';
import { useEffect } from 'react';
import { LOCAL_ORIGIN } from '../../lib/crdt/origins.ts';
import { useYDoc } from '../../lib/local-store/index.ts';
import { workspaceDocName } from './default-workspace.ts';
import { useWorkspaceEntries } from './use-workspace-entries.ts';
import { WorkspaceSync } from './workspace-sync.tsx';

export const DEFAULT_WORKSPACE_NAME = 'My notes';

/** A workspace: the notes sidebar and, beside it, the open note (or an empty state). */
export function WorkspaceLayout() {
  const { workspaceId } = useParams({ from: '/w/$workspaceId' });
  const workspace = useYDoc(workspaceDocName(workspaceId));
  const ready = workspace.status === 'ready' ? workspace.doc : null;
  const notes = useWorkspaceEntries(ready).filter((entry) => entry.kind === 'note');
  const navigate = useNavigate();

  useEffect(() => {
    if (ready === null) return;
    ensureWorkspaceMeta(
      ready,
      { name: DEFAULT_WORKSPACE_NAME, createdAt: Date.now() },
      LOCAL_ORIGIN,
    );
  }, [ready]);

  function createNote(): void {
    if (ready === null) return;
    const docId = createId();
    addDocEntry(ready, { id: docId, kind: 'note', title: '', createdAt: Date.now() }, LOCAL_ORIGIN);
    void navigate({ to: '/w/$workspaceId/n/$docId', params: { workspaceId, docId } });
  }

  return (
    <div className="grid gap-6 md:grid-cols-[16.5rem_minmax(0,1fr)] md:gap-10">
      <aside
        aria-labelledby="notes-heading"
        className="h-fit space-y-4 rounded-2xl border border-line bg-surface/85 p-3 shadow-soft backdrop-blur md:sticky md:top-20"
      >
        <div className="flex items-center justify-between gap-2 px-1.5 pt-1">
          <h2
            id="notes-heading"
            className="text-xs font-semibold uppercase tracking-widest text-muted"
          >
            Notes
          </h2>
          <button
            type="button"
            onClick={createNote}
            disabled={ready === null}
            className="kp-press inline-flex items-center gap-1.5 rounded-xl bg-accent px-3 py-1.5 text-sm font-semibold text-on-accent shadow-soft hover:shadow-lift disabled:opacity-50"
          >
            <span aria-hidden="true" className="text-base leading-none">
              +
            </span>
            New note
          </button>
        </div>
        {workspace.status === 'loading' && (
          <p role="status" className="px-1.5 pb-1 text-sm text-muted">
            Loading your notes…
          </p>
        )}
        {workspace.status === 'error' && (
          <p role="alert" className="px-1.5 pb-1 text-sm text-danger">
            Your notes couldn&apos;t be opened on this device.
          </p>
        )}
        {ready !== null && notes.length === 0 && (
          <p className="px-1.5 pb-1 text-sm text-muted">No notes yet.</p>
        )}
        {notes.length > 0 && (
          <nav aria-label="Notes">
            <ul className="space-y-0.5">
              {notes.map((note) => (
                <li key={note.id} className="kp-enter">
                  <Link
                    to="/w/$workspaceId/n/$docId"
                    params={{ workspaceId, docId: note.id }}
                    className="relative block truncate rounded-xl px-3 py-2 text-[15px] text-muted transition-colors duration-150 ease-out before:absolute before:inset-y-2 before:left-0 before:w-[3px] before:scale-y-0 before:rounded-full before:bg-accent before:transition-transform before:duration-300 before:ease-out hover:bg-raised hover:text-ink aria-[current=page]:bg-accent-soft aria-[current=page]:font-medium aria-[current=page]:text-ink aria-[current=page]:before:scale-y-100"
                  >
                    {note.title === '' ? 'Untitled' : note.title}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        )}
        <WorkspaceSync workspaceId={workspaceId} />
      </aside>
      <div className="kp-note-panel min-w-0">
        <Outlet />
      </div>
    </div>
  );
}

/** Shown in a workspace before a note is chosen. */
export function WorkspaceHome() {
  return (
    <section
      aria-labelledby="workspace-home-title"
      className="kp-enter flex min-h-[50vh] flex-col items-center justify-center gap-5 rounded-2xl border border-dashed border-line bg-surface/50 px-6 py-16 text-center"
    >
      <svg viewBox="0 0 96 72" aria-hidden="true" className="w-28 text-accent">
        <rect
          x="14"
          y="6"
          width="58"
          height="60"
          rx="10"
          className="fill-surface stroke-line"
          strokeWidth="2"
        />
        <rect
          x="24"
          y="12"
          width="58"
          height="60"
          rx="10"
          className="fill-raised stroke-line"
          strokeWidth="2"
        />
        <path
          d="M34 30c6 0 6 6 12 6s6-6 12-6 6 6 12 6M34 44c6 0 6 6 12 6s6-6 12-6 6 6 12 6"
          fill="none"
          stroke="currentColor"
          strokeWidth="3"
          strokeLinecap="round"
        />
      </svg>
      <div className="max-w-sm space-y-2">
        <h1
          id="workspace-home-title"
          className="font-display text-3xl font-semibold tracking-tight"
        >
          Your notes
        </h1>
        <p className="leading-relaxed text-muted">
          Choose a note from the list, or start one with New note. Everything is saved in this
          browser and works offline.
        </p>
      </div>
    </section>
  );
}
