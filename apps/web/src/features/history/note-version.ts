import { NOTE_FIELDS } from '@knitpad/shared';
import type { Editor, JSONContent } from '@tiptap/core';
import { yUndoPluginKey, yXmlFragmentToProsemirrorJSON } from '@tiptap/y-tiptap';
import * as Y from 'yjs';

/**
 * A note version's text as ProseMirror JSON, read from its saved Yjs state in a scratch doc that
 * nothing syncs. Null if the state can't be read.
 */
export function noteVersionContent(state: Uint8Array): JSONContent | null {
  const scratch = new Y.Doc();
  try {
    Y.applyUpdate(scratch, state);
    const json = yXmlFragmentToProsemirrorJSON(scratch.getXmlFragment(NOTE_FIELDS.content));
    // An empty note is one empty paragraph, as the editor shows it (the schema needs a block).
    return json.content.length === 0 ? { type: 'doc', content: [{ type: 'paragraph' }] } : json;
  } catch {
    // A version from a newer or broken client: the caller says it can't be shown.
    return null;
  } finally {
    scratch.destroy();
  }
}

/**
 * Restores a note version (M5, D55) as a forward edit, never a rewind: the editor's content is
 * replaced with the version's in one editor transaction. The Yjs binding writes only the
 * difference into the shared fragment, so it syncs like any edit, and the editor's own undo takes
 * it back in one step (capturing is stopped around it, so it never merges with typing). The title
 * isn't part of it: titles are renamed in place, outside the editor's undo.
 *
 * Returns false if the version can't be read or doesn't fit the editor's schema.
 */
export function restoreNoteVersion(editor: Editor, state: Uint8Array): boolean {
  const content = noteVersionContent(state);
  if (content === null) return false;
  const undoManager = yUndoPluginKey.getState(editor.state)?.undoManager;
  undoManager?.stopCapturing();
  try {
    return editor.commands.setContent(content, { errorOnInvalidContent: true });
  } catch {
    return false;
  } finally {
    undoManager?.stopCapturing();
  }
}
