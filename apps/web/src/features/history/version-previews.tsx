import type { BoardView } from '@knitpad/shared';
import type { JSONContent } from '@tiptap/core';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { useMemo } from 'react';
import { boardVersionView } from './board-version.ts';
import { noteVersionContent } from './note-version.ts';

function Unreadable() {
  return <p className="text-sm text-muted">This version can’t be shown.</p>;
}

/** A saved note version, read-only. */
export function NoteVersionPreview({ state }: { state: Uint8Array }) {
  const content = useMemo(() => noteVersionContent(state), [state]);
  return content === null ? <Unreadable /> : <NotePreview content={content} />;
}

/** A saved board version, read-only. */
export function BoardVersionPreview({ state }: { state: Uint8Array }) {
  const view = useMemo(() => boardVersionView(state), [state]);
  return view === null ? <Unreadable /> : <BoardPreview view={view} />;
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

/** A board version: its columns and their cards, in order, read-only. */
function BoardPreview({ view }: { view: BoardView }) {
  if (view.columns.length === 0) {
    return <p className="text-sm text-muted">This version of the board has no columns.</p>;
  }
  return (
    <div className="grid gap-3 sm:grid-cols-[repeat(auto-fill,minmax(10rem,1fr))]">
      {view.columns.map((column) => {
        const title = column.title === '' ? 'Untitled column' : column.title;
        return (
          <section
            key={column.id}
            aria-label={title}
            className="space-y-2 rounded-xl bg-raised p-3"
          >
            <h3 className="text-sm font-semibold text-ink">{title}</h3>
            {column.cards.length === 0 ? (
              <p className="text-xs text-muted">No cards</p>
            ) : (
              <ul className="space-y-1.5">
                {column.cards.map((card) => (
                  <li
                    key={card.id}
                    className="rounded-lg border border-line bg-surface px-2.5 py-1.5 text-sm text-ink"
                  >
                    {card.title === '' ? 'Untitled card' : card.title}
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}
