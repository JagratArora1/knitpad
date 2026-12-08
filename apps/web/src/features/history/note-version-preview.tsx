import type { JSONContent } from '@tiptap/core';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { useMemo } from 'react';
import { noteVersionContent } from './note-version.ts';
import { UnreadableVersion } from './unreadable-version.tsx';

/** A saved note version, read-only. */
export function NoteVersionPreview({ state }: { state: Uint8Array }) {
  const content = useMemo(() => noteVersionContent(state), [state]);
  return content === null ? <UnreadableVersion /> : <NotePreview content={content} />;
}

/**
 * A note version, read-only, in a plain (non-collaborative) editor with the note's schema: it
 * renders through ProseMirror like the note itself, and nothing in it syncs.
 */
function NotePreview({ content }: { content: JSONContent }) {
  const editor = useEditor(
    {
      extensions: [StarterKit.configure({ undoRedo: false, heading: { levels: [2, 3] } })],
      content,
      editable: false,
      editorProps: {
        attributes: {
          'aria-label': 'Version text',
          'aria-readonly': 'true',
          role: 'textbox',
          'aria-multiline': 'true',
          class: 'note-content px-1 py-1',
        },
      },
    },
    [content],
  );
  return <EditorContent editor={editor} />;
}
