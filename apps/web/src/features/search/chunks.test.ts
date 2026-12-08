import { Editor } from '@tiptap/core';
import { afterEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { noteExtensions } from '../editor/extensions.ts';
import { MAX_CHUNK_CHARS, normaliseChunkText, noteChunks } from './chunks.ts';

const editors: Editor[] = [];
afterEach(() => {
  for (const editor of editors.splice(0)) editor.destroy();
});

/** A note doc written through the real editor, so the Yjs layout is the app's. */
function note(html: string): Y.Doc {
  const doc = new Y.Doc();
  const editor = new Editor({ extensions: noteExtensions(doc) });
  editors.push(editor);
  editor.commands.setContent(html);
  return doc;
}

describe('noteChunks', () => {
  it('gives the title, then each text block in order, wherever it is nested', () => {
    const doc = note(
      '<h2>Launch plan</h2><p>Ship on <strong>Thursday</strong>.</p>' +
        '<ul><li><p>Write tests</p></li><li><p>Tell people</p></li></ul>' +
        '<blockquote><p>Quote here</p></blockquote><pre><code>npm run check</code></pre>',
    );
    expect(noteChunks(doc, '  Weekly notes ')).toEqual([
      { kind: 'title', index: -1, text: 'Weekly notes' },
      { kind: 'block', index: 0, text: 'Launch plan' },
      { kind: 'block', index: 1, text: 'Ship on Thursday.' },
      { kind: 'block', index: 2, text: 'Write tests' },
      { kind: 'block', index: 3, text: 'Tell people' },
      { kind: 'block', index: 4, text: 'Quote here' },
      { kind: 'block', index: 5, text: 'npm run check' },
    ]);
  });

  it('skips empty blocks but keeps counting them, so indexes match the editor’s blocks', () => {
    const doc = note('<p>First</p><p></p><p>Third</p>');
    expect(noteChunks(doc, '')).toEqual([
      { kind: 'block', index: 0, text: 'First' },
      { kind: 'block', index: 2, text: 'Third' },
    ]);
  });

  it('turns line breaks and runs of spaces into single spaces', () => {
    const doc = note('<p>one<br>two   three</p>');
    expect(noteChunks(doc, '')).toEqual([{ kind: 'block', index: 0, text: 'one two three' }]);
  });

  it('caps very long blocks', () => {
    expect(normaliseChunkText('x'.repeat(MAX_CHUNK_CHARS + 50))).toHaveLength(MAX_CHUNK_CHARS);
  });
});
