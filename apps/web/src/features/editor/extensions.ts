import { NOTE_FIELDS } from '@knitpad/shared';
import type { Extensions } from '@tiptap/core';
import Collaboration from '@tiptap/extension-collaboration';
import CollaborationCaret from '@tiptap/extension-collaboration-caret';
import { Placeholder } from '@tiptap/extensions';
import StarterKit from '@tiptap/starter-kit';
import type { Awareness } from 'y-protocols/awareness';
import type * as Y from 'yjs';
import { BlockJump } from './block-jump.ts';
import { KeepRemoteBlocks } from './keep-remote-blocks.ts';

export const EDITOR_PLACEHOLDER = 'Start writing…';

/**
 * The note editor's extensions, bound to a note doc's `content` fragment.
 *
 * - `undoRedo: false`: verified in @tiptap/extension-collaboration 3.33.0, which brings its own
 *   undo (y-prosemirror's Yjs UndoManager, Mod-Z, Mod-Y, Shift-Mod-Z) and warns that it "is not
 *   compatible with @tiptap/extension-undo-redo" when StarterKit's history is left on (D23).
 * - Headings 2 and 3 only: the page's level-1 heading is the note title.
 */
export function noteExtensions(doc: Y.Doc, awareness: Awareness | null = null): Extensions {
  const extensions: Extensions = [
    StarterKit.configure({ undoRedo: false, heading: { levels: [2, 3] } }),
    Collaboration.configure({ document: doc, field: NOTE_FIELDS.content }),
    Placeholder.configure({ placeholder: EDITOR_PLACEHOLDER }),
    // Remote changes must never trigger TipTap's select-all-and-delete reset (D43).
    KeepRemoteBlocks,
    // Opening a search result at its block (M6, D58).
    BlockJump,
  ];
  if (awareness !== null) {
    // Other people's carets and selections, labelled with their names (M2, D36).
    extensions.push(
      CollaborationCaret.configure({
        provider: { awareness },
        user: (awareness.getLocalState()?.['user'] as Record<string, unknown> | undefined) ?? {},
        render: renderCaret,
      }),
    );
  }
  return extensions;
}

/** A remote caret: a thin bar in the person's colour with a name tag above it. */
function renderCaret(user: Record<string, unknown>): HTMLElement {
  const color = typeof user['color'] === 'string' ? user['color'] : '#57534e';
  const name = typeof user['name'] === 'string' ? user['name'].slice(0, 80) : 'Someone';
  const caret = document.createElement('span');
  caret.className = 'kp-caret';
  caret.style.setProperty('--kp-caret', color);
  const label = document.createElement('span');
  label.className = 'kp-caret-label';
  // textContent, never innerHTML: the name comes from another client and is untrusted.
  label.textContent = name;
  caret.append(label);
  return caret;
}
