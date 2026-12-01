import { NOTE_FIELDS } from '@knitpad/shared';
import type { Extensions } from '@tiptap/core';
import Collaboration from '@tiptap/extension-collaboration';
import { Placeholder } from '@tiptap/extensions';
import StarterKit from '@tiptap/starter-kit';
import type * as Y from 'yjs';

export const EDITOR_PLACEHOLDER = 'Start writing…';

/**
 * The note editor's extensions, bound to a note doc's `content` fragment.
 *
 * - `undoRedo: false`: verified in @tiptap/extension-collaboration 3.33.0, which brings its own
 *   undo (y-prosemirror's Yjs UndoManager, Mod-Z, Mod-Y, Shift-Mod-Z) and warns that it "is not
 *   compatible with @tiptap/extension-undo-redo" when StarterKit's history is left on (D23).
 * - Headings 2 and 3 only: the page's level-1 heading is the note title.
 */
export function noteExtensions(doc: Y.Doc): Extensions {
  return [
    StarterKit.configure({ undoRedo: false, heading: { levels: [2, 3] } }),
    Collaboration.configure({ document: doc, field: NOTE_FIELDS.content }),
    Placeholder.configure({ placeholder: EDITOR_PLACEHOLDER }),
  ];
}
