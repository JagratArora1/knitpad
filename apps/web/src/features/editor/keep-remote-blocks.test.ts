import { NOTE_FIELDS } from '@knitpad/shared';
import { Editor } from '@tiptap/core';
import { afterEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { docWithClientId } from '../../test/yjs.ts';
import { noteExtensions } from './extensions.ts';

const editors: Editor[] = [];

function editorOn(doc: Y.Doc): Editor {
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: noteExtensions(doc),
  });
  editors.push(editor);
  return editor;
}

function blocks(editor: Editor): string[] {
  return (editor.getJSON().content ?? []).map(
    (node) =>
      `${node.type ?? ''}${node.attrs?.['level'] === undefined ? '' : String(node.attrs['level'])}`,
  );
}

afterEach(() => {
  for (const editor of editors.splice(0)) editor.destroy();
});

describe('KeepRemoteBlocks (D43)', () => {
  it('keeps a heading when a remote change reaches a fully selected, empty note', () => {
    // The editor property test's counterexample (seed -836085811), by hand.
    const a = docWithClientId(1);
    const b = docWithClientId(2);
    const fromA: Uint8Array[] = [];
    a.on('update', (update: Uint8Array) => fromA.push(update));
    const editorA = editorOn(a);
    const editorB = editorOn(b);

    editorB.chain().setTextSelection(1).toggleHeading({ level: 2 }).run(); // B: heading (+ trailing paragraph)
    editorA.chain().setTextSelection(1).splitBlock().run(); // A: two empty paragraphs
    editorB.commands.setTextSelection({ from: 1, to: 3 }); // B selects the whole (empty) note

    for (const update of fromA) Y.applyUpdate(b, update, 'remote');
    Y.applyUpdate(a, Y.encodeStateAsUpdate(b, Y.encodeStateVector(a)), 'remote');

    expect(blocks(editorB)).toEqual(['paragraph', 'paragraph', 'heading2', 'paragraph']);
    expect(editorB.getJSON()).toEqual(editorA.getJSON());
    expect(b.getXmlFragment(NOTE_FIELDS.content).toJSON()).toBe(
      a.getXmlFragment(NOTE_FIELDS.content).toJSON(),
    );
  });

  it('still resets the blocks when a person selects everything and deletes it', () => {
    const editor = editorOn(new Y.Doc());
    editor.chain().setTextSelection(1).toggleHeading({ level: 2 }).insertContent('Plan').run();
    expect(blocks(editor)[0]).toBe('heading2');

    editor.chain().selectAll().deleteSelection().run();
    expect(blocks(editor)).toEqual(['paragraph']);
  });
});
