import { Editor } from '@tiptap/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { noteChunks } from '../search/chunks.ts';
import { HIGHLIGHT_MS, jumpToBlock, textBlockRange } from './block-jump.ts';
import { noteExtensions } from './extensions.ts';

const editors: Editor[] = [];
afterEach(() => {
  for (const editor of editors.splice(0)) editor.destroy();
  vi.useRealTimers();
});

function editorWith(html: string, note = new Y.Doc()): Editor {
  const element = document.createElement('div');
  document.body.append(element);
  const editor = new Editor({ element, extensions: noteExtensions(note) });
  editors.push(editor);
  editor.commands.setContent(html);
  return editor;
}

const NESTED =
  '<h2>Plan</h2><p>Ship <em>Thursday</em>.</p><ul><li><p>Tests</p></li><li><p>Docs</p></li></ul>' +
  '<p></p><blockquote><p>Quote</p></blockquote><hr><pre><code>npm run check</code></pre>';

describe('jumping to a search result', () => {
  it('numbers text blocks exactly as the search chunks do', () => {
    const note = new Y.Doc();
    const editor = editorWith(NESTED, note);
    // The same note, read through Yjs as the indexer reads it.
    const chunks = noteChunks(note, '');
    expect(chunks.map((chunk) => chunk.index)).toEqual([0, 1, 2, 3, 5, 6]);
    for (const chunk of chunks) {
      const range = textBlockRange(editor.state.doc, chunk.index);
      expect(range).not.toBeNull();
      const node = editor.state.doc.nodeAt(range?.from ?? -1);
      expect(node?.textContent).toBe(chunk.text);
    }
    expect(textBlockRange(editor.state.doc, 99)).toBeNull();
  });

  it('puts the cursor in the block and highlights it for a moment', () => {
    vi.useFakeTimers();
    const editor = editorWith(NESTED);
    expect(jumpToBlock(editor, 3)).toBe(true);
    expect(editor.state.selection.$from.parent.textContent).toBe('Docs');
    const lit = () => editor.view.dom.querySelectorAll('.kp-search-hit');
    expect(lit()).toHaveLength(1);
    expect(lit()[0]?.textContent).toBe('Docs');
    vi.advanceTimersByTime(HIGHLIGHT_MS);
    expect(lit()).toHaveLength(0);
  });

  it('says so when the note has no such block', () => {
    expect(jumpToBlock(editorWith('<p>Only one</p>'), 4)).toBe(false);
  });
});
