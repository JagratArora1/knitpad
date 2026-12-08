import { NOTE_FIELDS } from '@knitpad/shared';
import { Editor } from '@tiptap/core';
import { afterEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { noteExtensions } from '../../features/editor/extensions.ts';
import { noteChunks } from '../../features/search/chunks.ts';
import { fillLargeNote, LARGE_NOTE_END } from './large-note.ts';

const editors: Editor[] = [];
afterEach(() => {
  for (const editor of editors.splice(0)) editor.destroy();
});

describe('large note generator', () => {
  it('writes exactly the asked number of text blocks, which the editor reads as written', () => {
    const note = new Y.Doc();
    fillLargeNote(note, { blocks: 500, seed: 7, perTransaction: 64 });
    const editor = new Editor({ extensions: noteExtensions(note) });
    editors.push(editor);

    let textBlocks = 0;
    const kinds = new Set<string>();
    editor.state.doc.descendants((node) => {
      if (node.isTextblock) {
        if (node.textContent !== '') textBlocks += 1;
        kinds.add(
          node.type.name === 'heading' ? `h${String(node.attrs['level'])}` : node.type.name,
        );
        return false;
      }
      kinds.add(node.type.name);
      return true;
    });
    expect(textBlocks).toBe(500);
    expect(kinds).toEqual(new Set(['h2', 'paragraph', 'bulletList', 'listItem']));
    expect(noteChunks(note, '').filter((chunk) => chunk.text !== '')).toHaveLength(500);
    expect(noteChunks(note, '').at(-1)?.text).toBe(LARGE_NOTE_END);
  });

  it('is the same note for the same seed', () => {
    const one = new Y.Doc();
    const two = new Y.Doc();
    fillLargeNote(one, { blocks: 120, seed: 3 });
    fillLargeNote(two, { blocks: 120, seed: 3 });
    expect(one.getXmlFragment(NOTE_FIELDS.content).toJSON()).toBe(
      two.getXmlFragment(NOTE_FIELDS.content).toJSON(),
    );
  });
});
