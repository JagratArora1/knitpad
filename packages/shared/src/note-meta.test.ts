import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { ensureNoteMeta, readNoteTitle, setNoteTitle } from './note-meta.ts';
import { NOTE_FIELDS, SCHEMA_VERSION } from './schema.ts';
import { MAX_TITLE_LENGTH } from './workspace-index.ts';

const LOCAL = 'local';

describe('note meta', () => {
  it('is filled in once, with the schema version', () => {
    const note = new Y.Doc();
    ensureNoteMeta(note, { title: '  Plans  ', createdAt: 5 }, LOCAL);
    ensureNoteMeta(note, { title: 'Other', createdAt: 9 }, LOCAL);
    const meta = note.getMap(NOTE_FIELDS.meta).toJSON();
    expect(meta).toEqual({ title: 'Plans', createdAt: 5, schemaVersion: SCHEMA_VERSION });
  });

  it('keeps a title typed before the meta was filled in', () => {
    const note = new Y.Doc();
    setNoteTitle(note, 'Typed first', LOCAL);
    ensureNoteMeta(note, { title: 'From the index', createdAt: 1 }, LOCAL);
    expect(readNoteTitle(note)).toBe('Typed first');
  });

  it('stores the title as typed, capped but not trimmed', () => {
    const note = new Y.Doc();
    setNoteTitle(note, 'Trip ', LOCAL);
    expect(readNoteTitle(note)).toBe('Trip ');
    setNoteTitle(note, 'y'.repeat(MAX_TITLE_LENGTH + 10), LOCAL);
    expect(readNoteTitle(note)).toHaveLength(MAX_TITLE_LENGTH);
  });

  it('writes nothing when the title is unchanged', () => {
    const note = new Y.Doc();
    setNoteTitle(note, 'Same', LOCAL);
    let updates = 0;
    note.on('update', () => (updates += 1));
    setNoteTitle(note, 'Same', LOCAL);
    expect(updates).toBe(0);
  });
});
