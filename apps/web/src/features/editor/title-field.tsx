import { readNoteTitle, renameDocEntry, setNoteTitle } from '@knitpad/shared';
import { useEffect, useMemo, useRef, useSyncExternalStore, type KeyboardEvent } from 'react';
import type * as Y from 'yjs';
import { LOCAL_ORIGIN } from '../../lib/crdt/origins.ts';

/** The note's title, live from its meta map. */
function useNoteTitle(note: Y.Doc): string {
  const source = useMemo(
    () => ({
      subscribe: (listener: () => void) => {
        note.on('update', listener);
        return () => note.off('update', listener);
      },
      getSnapshot: () => readNoteTitle(note),
    }),
    [note],
  );
  return useSyncExternalStore(source.subscribe, source.getSnapshot);
}

/**
 * The title input. Writes the title to the note's meta and the trimmed title to the workspace
 * index (the sidebar). Enter moves the cursor into the note body.
 */
export function TitleField({
  note,
  workspace,
  noteId,
  onEnter,
  readOnly = false,
}: {
  note: Y.Doc;
  workspace: Y.Doc;
  noteId: string;
  onEnter: () => void;
  readOnly?: boolean;
}) {
  const title = useNoteTitle(note);
  const input = useRef<HTMLInputElement>(null);

  // A note opened without a title (just created) starts with the cursor in the title. Only on
  // mount: focus never jumps while someone is typing elsewhere.
  useEffect(() => {
    if (!readOnly && readNoteTitle(note) === '') input.current?.focus();
  }, [note, readOnly]);

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>): void {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    onEnter();
  }

  return (
    <input
      ref={input}
      type="text"
      aria-label="Title"
      placeholder="Untitled"
      value={title}
      readOnly={readOnly}
      maxLength={200}
      onChange={(event) => {
        setNoteTitle(note, event.target.value, LOCAL_ORIGIN);
        renameDocEntry(workspace, noteId, event.target.value, LOCAL_ORIGIN);
      }}
      onKeyDown={onKeyDown}
      className="w-full rounded-xl bg-transparent px-1 py-1 font-display text-4xl font-semibold tracking-tight text-ink placeholder:text-muted/60 sm:text-5xl"
    />
  );
}
