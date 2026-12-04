import { ensureBoardMeta, renameDocEntry } from '@knitpad/shared';
import { useParams } from '@tanstack/react-router';
import { useEffect } from 'react';
import { LOCAL_ORIGIN } from '../../lib/crdt/origins.ts';
import { useYDoc } from '../../lib/local-store/index.ts';
import { boardDocName, workspaceDocName } from '../workspace/default-workspace.ts';
import { useWorkspaceEntries } from '../workspace/use-workspace-entries.ts';
import { Board } from './board.tsx';

/** The board route: finds the board in the workspace index, then opens its doc. */
export function BoardPage() {
  const { workspaceId, docId } = useParams({ from: '/w/$workspaceId/b/$docId' });
  const workspace = useYDoc(workspaceDocName(workspaceId));
  const ready = workspace.status === 'ready' ? workspace.doc : null;
  const entry = useWorkspaceEntries(ready).find(
    (item) => item.id === docId && item.kind === 'board',
  );
  const board = useYDoc(boardDocName(workspaceId, docId));
  const boardDoc = board.status === 'ready' ? board.doc : null;
  const createdAt = entry?.createdAt;

  useEffect(() => {
    if (boardDoc !== null && createdAt !== undefined) {
      ensureBoardMeta(boardDoc, { createdAt }, LOCAL_ORIGIN);
    }
  }, [boardDoc, createdAt]);

  if (ready === null) return <Status text="Opening…" />;
  if (entry === undefined) {
    return (
      <section aria-labelledby="board-missing-title" className="kp-enter space-y-2 py-10">
        <h1 id="board-missing-title" className="font-display text-3xl font-semibold tracking-tight">
          Board not found
        </h1>
        <p className="text-muted">This board isn&apos;t in this workspace on this device.</p>
      </section>
    );
  }
  return (
    <article aria-labelledby="board-title" className="space-y-6">
      <h1 id="board-title" className="sr-only">
        {entry.title === '' ? 'Untitled board' : entry.title}
      </h1>
      <input
        type="text"
        aria-label="Board title"
        placeholder="Untitled board"
        value={entry.title}
        maxLength={200}
        onChange={(event) => renameDocEntry(ready, docId, event.target.value, LOCAL_ORIGIN)}
        className="w-full rounded-xl bg-transparent px-1 py-1 font-display text-4xl font-semibold tracking-tight text-ink placeholder:text-muted/60 sm:text-5xl"
      />
      {board.status === 'error' && (
        <p role="alert" className="text-sm text-danger">
          This board couldn&apos;t be opened on this device.
        </p>
      )}
      {boardDoc === null ? <Status text="Opening the board…" /> : <Board board={boardDoc} />}
    </article>
  );
}

function Status({ text }: { text: string }) {
  return (
    <p role="status" className="text-sm text-muted">
      {text}
    </p>
  );
}
