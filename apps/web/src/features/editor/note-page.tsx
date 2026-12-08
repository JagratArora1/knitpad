import { ensureNoteMeta, type DocEntry } from '@knitpad/shared';
import { useNavigate, useParams, useRouteContext, useSearch } from '@tanstack/react-router';
import { useEffect } from 'react';
import type * as Y from 'yjs';
import { LOCAL_ORIGIN } from '../../lib/crdt/origins.ts';
import { useYDoc } from '../../lib/local-store/index.ts';
import { useDocAwareness } from '../../lib/sync/presence.ts';
import { useLocalAutoVersions, useVersionSource } from '../../lib/versions/use-versions.ts';
import { useSearchSession } from '../search/search-context.ts';
import { noteDocName, workspaceDocName } from '../workspace/default-workspace.ts';
import { ReadOnlyNotice } from '../share/read-only-notice.tsx';
import { useWorkspaceEntries } from '../workspace/use-workspace-entries.ts';
import { useWorkspaceRole } from '../workspace/use-workspace-role.ts';
import { NoteEditor } from './note-editor.tsx';

/** The note route: finds the note in the workspace index, then opens its doc. */
export function NotePage() {
  const { workspaceId, docId } = useParams({ from: '/w/$workspaceId/n/$docId' });
  const workspace = useYDoc(workspaceDocName(workspaceId));
  const ready = workspace.status === 'ready' ? workspace.doc : null;
  const entry = useWorkspaceEntries(ready).find((item) => item.id === docId);

  if (ready === null) return <Loading />;
  if (entry === undefined) {
    return (
      <section
        aria-labelledby="note-missing-title"
        className="kp-enter mx-auto max-w-3xl space-y-2 py-10"
      >
        <h1 id="note-missing-title" className="font-display text-3xl font-semibold tracking-tight">
          Note not found
        </h1>
        <p className="text-muted">This note isn&apos;t in this workspace on this device.</p>
      </section>
    );
  }
  return <OpenNote workspace={ready} workspaceId={workspaceId} entry={entry} />;
}

function OpenNote({
  workspace,
  workspaceId,
  entry,
}: {
  workspace: Y.Doc;
  workspaceId: string;
  entry: DocEntry;
}) {
  const noteName = noteDocName(workspaceId, entry.id);
  const note = useYDoc(noteName);
  const { sync } = useRouteContext({ from: '__root__' });
  const awareness = useDocAwareness(sync, noteName);
  const ready = note.status === 'ready' ? note.doc : null;
  const { title, createdAt } = entry;
  const readOnly = useWorkspaceRole(workspaceId) === 'viewer';
  const { block } = useSearch({ from: '/w/$workspaceId/n/$docId' });
  const navigate = useNavigate({ from: '/w/$workspaceId/n/$docId' });
  const search = useSearchSession();
  // Local-only notes keep their own versions; the server keeps synced ones' (D54).
  const autoVersionsFailed = useLocalAutoVersions(sync, noteName, ready, !readOnly);
  const versions = useVersionSource(sync, noteName, ready);

  useEffect(() => {
    // A viewer's writes would never sync (the server drops them), so a viewer writes nothing.
    if (ready !== null && !readOnly) ensureNoteMeta(ready, { title, createdAt }, LOCAL_ORIGIN);
  }, [ready, title, createdAt, readOnly]);

  useEffect(() => {
    // Every change, local or remote, re-indexes the note for search once it settles (M6, D58).
    if (ready === null || search === null) return;
    const changed = (): void => search.noteChanged(entry.id);
    ready.on('update', changed);
    return () => ready.off('update', changed);
  }, [ready, search, entry.id]);

  return (
    <article aria-labelledby="note-title" className="space-y-4">
      {/* The visible title is an input; this heading gives the page its level-1 heading. */}
      <h1 id="note-title" className="sr-only">
        {title === '' ? 'Untitled' : title}
      </h1>
      {readOnly && (
        <div className="mx-auto max-w-3xl">
          <ReadOnlyNotice what="note" />
        </div>
      )}
      {note.status === 'error' && (
        <p role="alert" className="mx-auto max-w-3xl text-sm text-danger">
          This note couldn&apos;t be opened on this device.
        </p>
      )}
      {autoVersionsFailed && (
        <div className="mx-auto max-w-3xl">
          <AutoVersionsFailed />
        </div>
      )}
      {ready === null ? (
        <Loading />
      ) : (
        <NoteEditor
          key={entry.id}
          note={ready}
          workspace={workspace}
          noteId={entry.id}
          awareness={awareness}
          readOnly={readOnly}
          versions={versions}
          jumpTo={block ?? null}
          onJumped={() => {
            // The block is shown; drop it from the address, so choosing it again jumps again.
            void navigate({ search: {}, replace: true, viewTransition: false });
          }}
        />
      )}
    </article>
  );
}

function Loading() {
  return (
    <p role="status" className="mx-auto max-w-3xl text-sm text-muted">
      Opening…
    </p>
  );
}

function AutoVersionsFailed() {
  return (
    <p role="status" className="text-sm text-danger">
      Automatic versions couldn&apos;t be saved on this device.
    </p>
  );
}
