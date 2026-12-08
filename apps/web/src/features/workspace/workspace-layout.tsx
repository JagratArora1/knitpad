import { addDocEntry, createId, ensureWorkspaceMeta } from '@knitpad/shared';
import { Link, Outlet, useNavigate, useParams } from '@tanstack/react-router';
import { useEffect } from 'react';
import { LOCAL_ORIGIN } from '../../lib/crdt/origins.ts';
import { useYDoc } from '../../lib/local-store/index.ts';
import { SearchProvider } from '../search/search-provider.tsx';
import { SearchPalette } from '../search/search-palette.tsx';
import { workspaceDocName } from './default-workspace.ts';
import { useWorkspaceEntries } from './use-workspace-entries.ts';
import { useWorkspaceRole } from './use-workspace-role.ts';
import { WorkspaceSync } from './workspace-sync.tsx';

export const DEFAULT_WORKSPACE_NAME = 'My notes';

const LINK_CLASS =
  'relative block truncate rounded-xl px-3 py-2 text-[15px] text-muted transition-colors duration-150 ease-out before:absolute before:inset-y-2 before:left-0 before:w-[3px] before:scale-y-0 before:rounded-full before:bg-accent before:transition-transform before:duration-300 before:ease-out hover:bg-raised hover:text-ink aria-[current=page]:bg-accent-soft aria-[current=page]:font-medium aria-[current=page]:text-ink aria-[current=page]:before:scale-y-100';

const NEW_BUTTON_CLASS =
  'kp-press inline-flex items-center gap-1.5 rounded-xl bg-accent px-3 py-1.5 text-sm font-semibold text-on-accent shadow-soft hover:shadow-lift disabled:opacity-50';

/** A group's heading row: its name and its "New …" button. */
function GroupHeader({
  id,
  title,
  action,
  disabled,
  onCreate,
}: {
  id: string;
  title: string;
  action: string;
  disabled: boolean;
  onCreate: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-2 px-1.5 pt-1">
      <h2 id={id} className="text-xs font-semibold uppercase tracking-widest text-muted">
        {title}
      </h2>
      <button type="button" onClick={onCreate} disabled={disabled} className={NEW_BUTTON_CLASS}>
        <span aria-hidden="true" className="text-base leading-none">
          +
        </span>
        {action}
      </button>
    </div>
  );
}

/** A workspace: its notes and boards in the sidebar and, beside them, the open one (or an empty state). */
export function WorkspaceLayout() {
  const { workspaceId } = useParams({ from: '/w/$workspaceId' });
  const workspace = useYDoc(workspaceDocName(workspaceId));
  const ready = workspace.status === 'ready' ? workspace.doc : null;
  const entries = useWorkspaceEntries(ready);
  const notes = entries.filter((entry) => entry.kind === 'note');
  const boards = entries.filter((entry) => entry.kind === 'board');
  const navigate = useNavigate();
  // Viewers can't add notes or boards (the server would drop them, D50).
  const readOnly = useWorkspaceRole(workspaceId) === 'viewer';

  useEffect(() => {
    if (ready === null || readOnly) return;
    ensureWorkspaceMeta(
      ready,
      { name: DEFAULT_WORKSPACE_NAME, createdAt: Date.now() },
      LOCAL_ORIGIN,
    );
  }, [ready, readOnly]);

  function createNote(): void {
    if (ready === null) return;
    const docId = createId();
    addDocEntry(ready, { id: docId, kind: 'note', title: '', createdAt: Date.now() }, LOCAL_ORIGIN);
    void navigate({ to: '/w/$workspaceId/n/$docId', params: { workspaceId, docId } });
  }

  function createBoard(): void {
    if (ready === null) return;
    const docId = createId();
    addDocEntry(
      ready,
      { id: docId, kind: 'board', title: '', createdAt: Date.now() },
      LOCAL_ORIGIN,
    );
    void navigate({ to: '/w/$workspaceId/b/$docId', params: { workspaceId, docId } });
  }

  return (
    <SearchProvider workspaceId={workspaceId} workspace={ready}>
      <div className="grid gap-6 md:grid-cols-[16.5rem_minmax(0,1fr)] md:gap-10">
        <aside
          aria-label="Workspace"
          className="h-fit space-y-4 rounded-2xl border border-line bg-surface/85 p-3 shadow-soft backdrop-blur md:sticky md:top-20"
        >
          {ready !== null && <SearchPalette workspaceId={workspaceId} entries={entries} />}
          <GroupHeader
            id="notes-heading"
            title="Notes"
            action="New note"
            disabled={ready === null || readOnly}
            onCreate={createNote}
          />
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
                      className={LINK_CLASS}
                    >
                      {note.title === '' ? 'Untitled' : note.title}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          )}

          <div className="border-t border-line/70 pt-3">
            <GroupHeader
              id="boards-heading"
              title="Boards"
              action="New board"
              disabled={ready === null || readOnly}
              onCreate={createBoard}
            />
          </div>
          {ready !== null && boards.length === 0 && (
            <p className="px-1.5 pb-1 text-sm text-muted">No boards yet.</p>
          )}
          {boards.length > 0 && (
            <nav aria-label="Boards">
              <ul className="space-y-0.5">
                {boards.map((board) => (
                  <li key={board.id} className="kp-enter">
                    <Link
                      to="/w/$workspaceId/b/$docId"
                      params={{ workspaceId, docId: board.id }}
                      className={LINK_CLASS}
                    >
                      {board.title === '' ? 'Untitled board' : board.title}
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
    </SearchProvider>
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
