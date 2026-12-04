import { EditorContent, useEditor } from '@tiptap/react';
import type { Awareness } from 'y-protocols/awareness';
import type * as Y from 'yjs';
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
}: {
  note: Y.Doc;
  workspace: Y.Doc;
  noteId: string;
  /** The note's presence channel while it syncs (M2); null when local-only. */
  awareness?: Awareness | null;
  /** True for viewers (M4, D50): the text can be read and selected, not changed. */
  readOnly?: boolean;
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

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <PeopleInNote awareness={awareness} />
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
