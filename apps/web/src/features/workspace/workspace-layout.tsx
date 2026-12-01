import { addDocEntry, createId, ensureWorkspaceMeta } from '@knitpad/shared';
import { Link, Outlet, useNavigate, useParams } from '@tanstack/react-router';
import { useEffect } from 'react';
import { LOCAL_ORIGIN } from '../../lib/crdt/origins.ts';
import { useYDoc } from '../../lib/local-store/index.ts';
import { workspaceDocName } from './default-workspace.ts';
import { useWorkspaceEntries } from './use-workspace-entries.ts';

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
    <div className="grid gap-8 md:grid-cols-[15rem_minmax(0,1fr)]">
      <aside aria-labelledby="notes-heading" className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 id="notes-heading" className="text-sm font-semibold uppercase tracking-wide">
            Notes
          </h2>
          <button
            type="button"
            onClick={createNote}
            disabled={ready === null}
            className="rounded-md bg-amber-300 px-3 py-1.5 text-sm font-medium text-stone-950 hover:bg-amber-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-500 disabled:opacity-50"
          >
            New note
          </button>
        </div>
        {workspace.status === 'loading' && (
          <p role="status" className="text-sm text-stone-600 dark:text-stone-400">
            Loading your notes…
          </p>
        )}
        {workspace.status === 'error' && (
          <p role="alert" className="text-sm text-red-700 dark:text-red-400">
            Your notes couldn&apos;t be opened on this device.
          </p>
        )}
        {ready !== null && notes.length === 0 && (
          <p className="text-sm text-stone-600 dark:text-stone-400">No notes yet.</p>
        )}
        {notes.length > 0 && (
          <nav aria-label="Notes">
            <ul className="space-y-1">
              {notes.map((note) => (
                <li key={note.id}>
                  <Link
                    to="/w/$workspaceId/n/$docId"
                    params={{ workspaceId, docId: note.id }}
                    className="block truncate rounded-md px-2 py-1.5 text-sm hover:bg-stone-200 focus-visible:outline-2 focus-visible:outline-amber-500 aria-[current=page]:bg-stone-200 aria-[current=page]:font-medium dark:hover:bg-stone-800 dark:aria-[current=page]:bg-stone-800"
                  >
                    {note.title === '' ? 'Untitled' : note.title}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        )}
      </aside>
      <div className="min-w-0">
        <Outlet />
      </div>
    </div>
  );
}

/** Shown in a workspace before a note is chosen. */
export function WorkspaceHome() {
  return (
    <section aria-labelledby="workspace-home-title" className="space-y-2">
      <h1 id="workspace-home-title" className="text-2xl font-bold tracking-tight">
        Your notes
      </h1>
      <p className="text-stone-700 dark:text-stone-300">
        Choose a note from the list, or start one with New note. Everything is saved in this browser
        and works offline.
      </p>
    </section>
  );
}
