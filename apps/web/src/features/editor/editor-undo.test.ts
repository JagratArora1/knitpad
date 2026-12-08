import { readNoteTitle, setNoteTitle } from '@knitpad/shared';
import { Editor } from '@tiptap/core';
import { afterEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { LOCAL_ORIGIN } from '../../lib/crdt/origins.ts';
import { docWithClientId } from '../../test/yjs.ts';
import { noteExtensions } from './extensions.ts';

/**
 * M5 box 1 (D53): the note editor's undo is TipTap Collaboration's y-prosemirror UndoManager,
 * which tracks only changes made through this editor. Two headless editors on two replicas, kept
 * in sync live as the sync server would.
 */

const REMOTE = 'remote';
const editors: Editor[] = [];

afterEach(() => {
  for (const editor of editors.splice(0)) editor.destroy();
});

/** Two replicas that forward every update to each other as it happens. */
function connectedReplicas(): [Y.Doc, Y.Doc] {
  const a = docWithClientId(1);
  const b = docWithClientId(2);
  a.on('update', (update: Uint8Array, origin: unknown) => {
    if (origin !== REMOTE) Y.applyUpdate(b, update, REMOTE);
  });
  b.on('update', (update: Uint8Array, origin: unknown) => {
    if (origin !== REMOTE) Y.applyUpdate(a, update, REMOTE);
  });
  return [a, b];
}

function editorFor(doc: Y.Doc): Editor {
  const editor = new Editor({ extensions: noteExtensions(doc) });
  editors.push(editor);
  return editor;
}

/** Types `text` at the end of the document, as a person would. */
function typeAtEnd(editor: Editor, text: string): void {
  editor.chain().focus('end').insertContent(text).run();
}

describe('note editor undo (two replicas)', () => {
  it('takes back only this person’s typing, on every replica, and redoes it', () => {
    const [a, b] = connectedReplicas();
    const mine = editorFor(a);
    const theirs = editorFor(b);

    typeAtEnd(mine, 'Mine. ');
    typeAtEnd(theirs, 'Theirs.');
    expect(mine.getText()).toBe('Mine. Theirs.');
    expect(theirs.getText()).toBe('Mine. Theirs.');

    expect(mine.can().undo()).toBe(true);
    mine.commands.undo();
    expect(mine.getText()).toBe('Theirs.');
    expect(theirs.getText()).toBe('Theirs.');

    mine.commands.redo();
    expect(theirs.getText()).toBe('Mine. Theirs.');

    theirs.commands.undo();
    expect(mine.getText()).toBe('Mine. ');
    expect(theirs.getText()).toBe('Mine. ');
  });

  it('has nothing to undo after changes that only arrived from another replica', () => {
    const [a, b] = connectedReplicas();
    const mine = editorFor(a);
    typeAtEnd(editorFor(b), 'Theirs.');
    expect(mine.getText()).toBe('Theirs.');
    expect(mine.can().undo()).toBe(false);
  });

  it('leaves the title alone: it is written outside the editor, with the app’s origin', () => {
    const [a] = connectedReplicas();
    const mine = editorFor(a);
    typeAtEnd(mine, 'Typed.');
    setNoteTitle(a, 'Renamed', LOCAL_ORIGIN);
    mine.commands.undo();
    expect(mine.getText()).toBe('');
    expect(readNoteTitle(a)).toBe('Renamed');
  });
});
