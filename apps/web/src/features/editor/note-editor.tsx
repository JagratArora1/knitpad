import { EditorContent, useEditor } from '@tiptap/react';
import type * as Y from 'yjs';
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
}: {
  note: Y.Doc;
  workspace: Y.Doc;
  noteId: string;
}) {
  const editor = useEditor(
    {
      extensions: noteExtensions(note),
      editorProps: {
        attributes: {
          id: 'note-content',
          'aria-label': 'Note content',
          'aria-multiline': 'true',
          role: 'textbox',
          class:
            'note-content min-h-64 rounded-md border border-stone-200 px-4 py-3 focus:outline-2 focus:outline-amber-500 dark:border-stone-800',
        },
      },
    },
    [note],
  );

  return (
    <div className="space-y-3">
      <TitleField
        note={note}
        workspace={workspace}
        noteId={noteId}
        onEnter={() => editor.commands.focus('start')}
      />
      <FormattingToolbar editor={editor} />
      <EditorContent editor={editor} />
    </div>
  );
}
