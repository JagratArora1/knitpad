import { EditorContent, useEditor } from '@tiptap/react';
import { useEffect, useEffectEvent } from 'react';
import type { Awareness } from 'y-protocols/awareness';
import type * as Y from 'yjs';
import type { VersionSource } from '../../lib/versions/version-source.ts';
import { restoreNoteVersion } from '../history/note-version.ts';
import { VersionHistory } from '../history/version-history.tsx';
import { NoteVersionPreview } from '../history/note-version-preview.tsx';
import { jumpToBlock, textBlockRange } from './block-jump.ts';
import { PeopleInNote } from './people-in-note.tsx';
import { noteExtensions } from './extensions.ts';
import { FormattingToolbar } from './formatting-toolbar.tsx';
import { TitleField } from './title-field.tsx';

/**
 * One note: its title, the formatting toolbar and the rich-text body. Every keystroke is a Yjs
 * update on `note`, which the LocalStore stores in IndexedDB.
 */
export function NoteEditor({
  note,
  workspace,
  noteId,
  awareness = null,
  readOnly = false,
  versions = null,
  jumpTo = null,
  onJumped,
}: {
  note: Y.Doc;
  workspace: Y.Doc;
  noteId: string;
  /** The note's presence channel while it syncs (M2); null when local-only. */
  awareness?: Awareness | null;
  /** True for viewers (M4, D50): the text can be read and selected, not changed. */
  readOnly?: boolean;
  /** The note's versions (M5, D55); null while they can't be reached. */
  versions?: VersionSource | null;
  /** A text block to open the note at (a search result, M6, D58), or null. */
  jumpTo?: number | null;
  /** Called once the jump is done, or given up on (the block no longer exists). */
  onJumped?: () => void;
}) {
  const editor = useEditor(
    {
      extensions: noteExtensions(note, awareness),
      editable: !readOnly,
      editorProps: {
        attributes: {
          id: 'note-content',
          'aria-label': 'Note content',
          'aria-multiline': 'true',
          'aria-readonly': readOnly ? 'true' : 'false',
          role: 'textbox',
          class: 'note-content min-h-[50vh] px-1 py-2',
        },
      },
    },
    [note, awareness, readOnly],
  );

  const jumped = useEffectEvent(() => onJumped?.());
  useEffect(() => {
    if (jumpTo === null) return;
    const block = jumpTo;
    // The Yjs binding fills the editor just after it mounts: wait for the block to exist.
    let done = false;
    const finish = (): void => {
      done = true;
      editor.off('transaction', attempt);
      window.clearTimeout(giveUp);
    };
    function attempt(): void {
      if (done || textBlockRange(editor.state.doc, block) === null) return;
      finish();
      // Not inside the transaction that revealed the block: dispatch after it.
      queueMicrotask(() => {
        jumpToBlock(editor, block);
        jumped();
      });
    }
    const giveUp = window.setTimeout(() => {
      finish();
      jumped();
    }, 3_000);
    editor.on('transaction', attempt);
    attempt();
    return finish;
  }, [editor, jumpTo]);

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <VersionHistory
          source={versions}
          what="note"
          readOnly={readOnly}
          preview={(state) => <NoteVersionPreview state={state} />}
          restore={(state) => restoreNoteVersion(editor, state)}
        />
        <PeopleInNote awareness={awareness} />
      </div>
      <TitleField
        note={note}
        workspace={workspace}
        noteId={noteId}
        readOnly={readOnly}
        onEnter={() => {
          // Synchronous on purpose: TipTap's focus() waits for an animation frame, and browsers
          // hold frames during a view transition, so typing right after Enter could land in the
          // title. Putting the cursor at the start and focusing the view directly can't race.
          editor.commands.setTextSelection(1);
          editor.view.focus();
        }}
      />
      {!readOnly && <FormattingToolbar editor={editor} />}
      <EditorContent editor={editor} />
    </div>
  );
}
