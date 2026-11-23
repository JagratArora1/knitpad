/**
 * Yjs document layouts. The string constants are the names of the root shared
 * types inside each Y.Doc. Renaming one is a data migration: bump
 * SCHEMA_VERSION and add a migration (see docs/ARCHITECTURE.md#data-model).
 */

export const SCHEMA_VERSION = 1;

/** A rich-text note. `content` is the Y.XmlFragment bound to TipTap's Collaboration extension. */
export const NOTE_FIELDS = {
  content: 'content',
  meta: 'meta',
} as const;

/**
 * A kanban board. Columns and cards are Y.Maps keyed by id. Order comes from a
 * fractional-index `position` string, and a card's column is a field on the
 * card, so a move is a single field write: concurrent moves converge to one
 * column (last writer wins) and never duplicate the card.
 */
export const BOARD_FIELDS = {
  columns: 'columns',
  cards: 'cards',
  meta: 'meta',
} as const;

/** The workspace index document: which notes and boards exist, with titles for the sidebar. */
export const WORKSPACE_FIELDS = {
  docs: 'docs',
  meta: 'meta',
} as const;

/** Plain-data views of the Y.Map entries above, as read by the UI. */
export interface BoardColumn {
  id: string;
  title: string;
  position: string;
}

export interface BoardCard {
  id: string;
  columnId: string;
  position: string;
  title: string;
  /** Optional link to a note document id with the card's long description. */
  noteId?: string;
}

export interface DocMeta {
  title: string;
  createdAt: number;
  schemaVersion: number;
}
