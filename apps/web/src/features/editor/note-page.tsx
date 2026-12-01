import { useParams } from '@tanstack/react-router';
import { useYDoc } from '../../lib/local-store/index.ts';
import { workspaceDocName } from '../workspace/default-workspace.ts';
import { useWorkspaceEntries } from '../workspace/use-workspace-entries.ts';

/** One note: its title and (from the next task) its editor. */
export function NotePage() {
  const { workspaceId, docId } = useParams({ from: '/w/$workspaceId/n/$docId' });
  const workspace = useYDoc(workspaceDocName(workspaceId));
  const ready = workspace.status === 'ready' ? workspace.doc : null;
  const entry = useWorkspaceEntries(ready).find((item) => item.id === docId);

  if (ready === null) return null;
  if (entry === undefined) {
    return (
      <section aria-labelledby="note-missing-title" className="space-y-2">
        <h1 id="note-missing-title" className="text-2xl font-bold tracking-tight">
          Note not found
        </h1>
        <p className="text-stone-700 dark:text-stone-300">
          This note isn&apos;t in this workspace on this device.
        </p>
      </section>
    );
  }
  return (
    <article aria-labelledby="note-title" className="space-y-4">
      <h1 id="note-title" className="text-2xl font-bold tracking-tight">
        {entry.title === '' ? 'Untitled' : entry.title}
      </h1>
    </article>
  );
}
