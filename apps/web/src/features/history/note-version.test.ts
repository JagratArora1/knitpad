import { NOTE_FIELDS } from '@knitpad/shared';
import { Editor } from '@tiptap/core';
import { yXmlFragmentToProsemirrorJSON } from '@tiptap/y-tiptap';
import { afterEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { docWithClientId } from '../../test/yjs.ts';
import { noteExtensions } from '../editor/extensions.ts';
import { noteVersionContent, restoreNoteVersion } from './note-version.ts';

/** M5 box 5 (D55): restoring a note version, with two headless editors on live-synced replicas. */

const REMOTE = 'remote';
const editors: Editor[] = [];

afterEach(() => {
  for (const editor of editors.splice(0)) editor.destroy();
});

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

function typeAtEnd(editor: Editor, text: string): void {
  editor.chain().focus('end').insertContent(text).run();
}

function content(doc: Y.Doc): unknown {
  return yXmlFragmentToProsemirrorJSON(doc.getXmlFragment(NOTE_FIELDS.content));
}

describe('restoring a note version', () => {
  it('makes the note equal to the version, on every replica, and one undo takes it back', () => {
    const [a, b] = connectedReplicas();
    const mine = editorFor(a);
    const theirs = editorFor(b);
    mine.commands.setContent('<h2>Plan</h2><p>First <strong>draft</strong>.</p>');
    const version = Y.encodeStateAsUpdate(a);
    const saved = content(a);

    typeAtEnd(theirs, ' Their addition.');
    typeAtEnd(mine, ' My addition.');
    const before = mine.getText();
    expect(before).toContain('Their addition.');

    expect(restoreNoteVersion(mine, version)).toBe(true);
    expect(content(a)).toEqual(saved);
    expect(content(b)).toEqual(saved);
    expect(theirs.getText()).toBe('Plan\n\nFirst draft.');

    mine.commands.undo();
    expect(mine.getText()).toBe(before);
    expect(theirs.getText()).toBe(before);
    mine.commands.redo();
    expect(content(b)).toEqual(saved);
  });

  it('is its own undo step, never merged with typing just before it', () => {
    const [a] = connectedReplicas();
    const mine = editorFor(a);
    typeAtEnd(mine, 'Saved.');
    const version = Y.encodeStateAsUpdate(a);
    typeAtEnd(mine, ' Typed just now.');

    restoreNoteVersion(mine, version);
    expect(mine.getText()).toBe('Saved.');
    mine.commands.undo();
    expect(mine.getText()).toBe('Saved. Typed just now.');
  });

  it('can restore an empty version', () => {
    const [a] = connectedReplicas();
    const mine = editorFor(a);
    const version = Y.encodeStateAsUpdate(a);
    typeAtEnd(mine, 'Something.');
    expect(restoreNoteVersion(mine, version)).toBe(true);
    expect(mine.getText()).toBe('');
  });

  it('refuses a version it can’t read, changing nothing', () => {
    const [a] = connectedReplicas();
    const mine = editorFor(a);
    typeAtEnd(mine, 'Keep me.');
    const garbage = new Uint8Array([1, 2, 3, 4, 5]);
    expect(noteVersionContent(garbage)).toBeNull();
    expect(restoreNoteVersion(mine, garbage)).toBe(false);
    expect(mine.getText()).toBe('Keep me.');
  });
});
