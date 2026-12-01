import { addDocEntry, NOTE_FIELDS, readDocEntry, readNoteTitle } from '@knitpad/shared';
import { getSchema } from '@tiptap/core';
import { prosemirrorJSONToYXmlFragment } from '@tiptap/y-tiptap';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { noteExtensions } from './extensions.ts';
import { NoteEditor } from './note-editor.tsx';

const NOTE_ID = 'note-test-0001';

function paragraphs(...texts: string[]) {
  return {
    type: 'doc',
    content: texts.map((text) => ({ type: 'paragraph', content: [{ type: 'text', text }] })),
  };
}

/** Writes ProseMirror JSON into a note doc's content fragment, as another editor would. */
function writeContent(doc: Y.Doc, json: unknown): void {
  const schema = getSchema(noteExtensions(doc));
  prosemirrorJSONToYXmlFragment(schema, json, doc.getXmlFragment(NOTE_FIELDS.content));
}

function setup(note = new Y.Doc()) {
  const workspace = new Y.Doc();
  addDocEntry(workspace, { id: NOTE_ID, kind: 'note', title: '', createdAt: 1 }, 'test');
  render(<NoteEditor note={note} workspace={workspace} noteId={NOTE_ID} />);
  return { note, workspace };
}

describe('NoteEditor', () => {
  it('shows the content stored in the note doc', async () => {
    const note = new Y.Doc();
    writeContent(note, paragraphs('Stored before the editor opened'));
    setup(note);
    expect(await screen.findByText('Stored before the editor opened')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Note content' })).toBeInTheDocument();
  });

  it('shows an edit made on another replica when its update arrives', async () => {
    const { note } = setup();
    const other = new Y.Doc();
    writeContent(other, paragraphs('Written on another device'));
    act(() => Y.applyUpdate(note, Y.encodeStateAsUpdate(other), 'remote'));
    expect(await screen.findByText('Written on another device')).toBeInTheDocument();
  });

  it('reports toggles with aria-pressed', async () => {
    const user = userEvent.setup();
    setup();
    const bold = screen.getByRole('button', { name: 'Bold' });
    expect(bold).toHaveAttribute('aria-pressed', 'false');
    await user.click(bold);
    await waitFor(() => expect(bold).toHaveAttribute('aria-pressed', 'true'));
  });

  it('is one tab stop, with arrow keys, Home and End between buttons', async () => {
    const user = userEvent.setup();
    setup();
    const toolbar = screen.getByRole('toolbar', { name: 'Formatting' });
    const buttons = Array.from(toolbar.querySelectorAll('button'));
    expect(buttons.filter((button) => button.tabIndex === 0)).toHaveLength(1);

    act(() => screen.getByRole('button', { name: 'Bold' }).focus());
    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('button', { name: 'Italic' })).toHaveFocus();
    await user.keyboard('{End}');
    expect(screen.getByRole('button', { name: 'Redo' })).toHaveFocus();
    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('button', { name: 'Bold' })).toHaveFocus();
    await user.keyboard('{ArrowLeft}');
    expect(screen.getByRole('button', { name: 'Redo' })).toHaveFocus();
  });

  it('marks undo and redo unavailable until there is something to undo, but keeps them focusable', () => {
    setup();
    for (const name of ['Undo', 'Redo']) {
      const button = screen.getByRole('button', { name });
      expect(button).toHaveAttribute('aria-disabled', 'true');
      expect(button).toBeEnabled();
    }
  });

  it('writes the title to the note and the trimmed title to the sidebar index', async () => {
    const user = userEvent.setup();
    const { note, workspace } = setup();
    await user.type(screen.getByRole('textbox', { name: 'Title' }), 'Trip plans ');
    expect(readNoteTitle(note)).toBe('Trip plans ');
    expect(readDocEntry(workspace, NOTE_ID)?.title).toBe('Trip plans');
  });

  it('moves into the note body when Enter is pressed in the title', async () => {
    const user = userEvent.setup();
    setup();
    await user.type(screen.getByRole('textbox', { name: 'Title' }), 'Groceries{Enter}');
    await waitFor(() =>
      expect(screen.getByRole('textbox', { name: 'Note content' })).toHaveFocus(),
    );
  });

  it('puts the cursor in the title of a note without one', () => {
    setup();
    expect(screen.getByRole('textbox', { name: 'Title' })).toHaveFocus();
  });
});
