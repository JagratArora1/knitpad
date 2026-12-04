/**
 * Board operations (M4, D9, D49). Layout (docs/ARCHITECTURE.md, Y.Doc layouts):
 *
 *   columns: Y.Map<columnId, Y.Map{ title, position }>
 *   cards:   Y.Map<cardId,   Y.Map{ title, columnId, position, noteId? }>
 *   meta:    Y.Map{ createdAt, schemaVersion }
 *
 * Order comes from fractional-index `position` keys, sorted with the id as tie-breaker, never from
 * array indexes. A move writes the card's `columnId` and `position` in one transaction, so
 * concurrent moves of one card end with it in exactly one place (the last writer's).
 *
 * Everything is derived on read (`readBoard`): nothing sorted or counted is stored. Data from other
 * replicas is untrusted, so reading skips malformed entries. A card whose column is gone (deleted
 * while someone moved the card into it) is shown at the top of the first column, marked
 * `recovered`, rather than lost.
 */
import * as Y from 'yjs';
import { isValidId } from './doc-names.ts';
import { isValidKey, keyBetween } from './fractional-index.ts';
import { BOARD_FIELDS, SCHEMA_VERSION, type BoardCard, type BoardColumn } from './schema.ts';

/** Longest column or card title kept, so one huge paste can't bloat every replica. */
export const MAX_BOARD_TITLE_LENGTH = 500;

export interface CardView extends BoardCard {
  /** True when the card's column no longer exists and it is shown in the first column instead. */
  recovered: boolean;
}

export interface ColumnView extends BoardColumn {
  cards: CardView[];
}

export interface BoardView {
  columns: ColumnView[];
  /** Cards with nowhere to show them: their column is gone and the board has no columns. */
  strays: CardView[];
}

type Entry = Y.Map<unknown>;

function columnsMap(board: Y.Doc): Y.Map<Entry> {
  return board.getMap<Entry>(BOARD_FIELDS.columns);
}

function cardsMap(board: Y.Doc): Y.Map<Entry> {
  return board.getMap<Entry>(BOARD_FIELDS.cards);
}

/** Trims and caps a title. Empty is allowed (the UI shows a placeholder). */
export function normaliseBoardTitle(title: string): string {
  return title.trim().slice(0, MAX_BOARD_TITLE_LENGTH);
}

/** Total order: position, then id. Plain comparison, so every replica sorts alike. */
function byPosition(a: { id: string; position: string }, b: { id: string; position: string }) {
  if (a.position !== b.position) return a.position < b.position ? -1 : 1;
  if (a.id !== b.id) return a.id < b.id ? -1 : 1;
  return 0;
}

function readString(entry: Entry, key: string): string | null {
  const value = entry.get(key);
  return typeof value === 'string' ? value : null;
}

function readColumn(id: string, entry: unknown): BoardColumn | null {
  if (!(entry instanceof Y.Map) || !isValidId(id)) return null;
  const position = readString(entry as Entry, 'position');
  if (position === null) return null;
  const title = readString(entry as Entry, 'title') ?? '';
  return { id, title: title.slice(0, MAX_BOARD_TITLE_LENGTH), position };
}

function readCard(id: string, entry: unknown): BoardCard | null {
  if (!(entry instanceof Y.Map) || !isValidId(id)) return null;
  const columnId = readString(entry as Entry, 'columnId');
  const position = readString(entry as Entry, 'position');
  if (columnId === null || position === null) return null;
  const title = readString(entry as Entry, 'title') ?? '';
  const noteId = readString(entry as Entry, 'noteId');
  return {
    id,
    columnId,
    position,
    title: title.slice(0, MAX_BOARD_TITLE_LENGTH),
    ...(noteId !== null && isValidId(noteId) ? { noteId } : {}),
  };
}

/** The board as the UI shows it: columns in order, each with its cards in order. */
export function readBoard(board: Y.Doc): BoardView {
  const columns: ColumnView[] = [];
  for (const [id, entry] of columnsMap(board)) {
    const column = readColumn(id, entry);
    if (column !== null) columns.push({ ...column, cards: [] });
  }
  columns.sort(byPosition);
  const byId = new Map(columns.map((column) => [column.id, column]));
  const lost: CardView[] = [];
  for (const [id, entry] of cardsMap(board)) {
    const card = readCard(id, entry);
    if (card === null) continue;
    const column = byId.get(card.columnId);
    if (column === undefined) lost.push({ ...card, recovered: true });
    else column.cards.push({ ...card, recovered: false });
  }
  for (const column of columns) column.cards.sort(byPosition);
  lost.sort(byPosition);
  const first = columns[0];
  if (first === undefined) return { columns, strays: lost };
  first.cards = [...lost, ...first.cards];
  return { columns, strays: [] };
}

/**
 * A key for slot `index` among `positions` (sorted). It uses the nearest valid keys around the
 * slot, and an upper key strictly above the lower one: with equal or malformed neighbours (from a
 * collision or another replica), the new key lands just past them rather than failing.
 */
function positionAt(positions: readonly string[], index: number, random: () => number): string {
  let lower: string | null = null;
  for (let i = index - 1; i >= 0; i -= 1) {
    const key = positions[i];
    if (key !== undefined && isValidKey(key)) {
      lower = key;
      break;
    }
  }
  let upper: string | null = null;
  for (let i = index; i < positions.length; i += 1) {
    const key = positions[i];
    if (key !== undefined && isValidKey(key) && (lower === null || key > lower)) {
      upper = key;
      break;
    }
  }
  return keyBetween(lower, upper, random);
}

function requireId(id: string, what: string): void {
  if (!isValidId(id)) throw new Error(`invalid ${what} id: ${JSON.stringify(id)}`);
}

/** Records when the board was made, once (the first writer wins; later calls change nothing). */
export function ensureBoardMeta(board: Y.Doc, meta: { createdAt: number }, origin: unknown): void {
  const map = board.getMap<unknown>(BOARD_FIELDS.meta);
  if (map.has('createdAt')) return;
  board.transact(() => {
    map.set('createdAt', meta.createdAt);
    map.set('schemaVersion', SCHEMA_VERSION);
  }, origin);
}

/** Adds a column at the end. Throws on an invalid or existing id, because the caller made it. */
export function addColumn(
  board: Y.Doc,
  column: { id: string; title: string },
  origin: unknown,
  random: () => number = Math.random,
): void {
  requireId(column.id, 'column');
  const columns = columnsMap(board);
  if (columns.has(column.id)) throw new Error(`column ${column.id} already exists`);
  const positions = readBoard(board).columns.map((c) => c.position);
  board.transact(() => {
    const entry = new Y.Map<unknown>();
    entry.set('title', normaliseBoardTitle(column.title));
    entry.set('position', positionAt(positions, positions.length, random));
    columns.set(column.id, entry);
  }, origin);
}

/** Renames a column. Returns false if it doesn't exist. */
export function renameColumn(board: Y.Doc, id: string, title: string, origin: unknown): boolean {
  const entry = columnsMap(board).get(id);
  if (!(entry instanceof Y.Map)) return false;
  board.transact(() => entry.set('title', normaliseBoardTitle(title)), origin);
  return true;
}

/**
 * Deletes a column and the cards in it (as this replica sees them). A card someone moves into it
 * at the same time survives and shows as recovered. Returns false if the column doesn't exist.
 */
export function deleteColumn(board: Y.Doc, id: string, origin: unknown): boolean {
  const columns = columnsMap(board);
  if (!columns.has(id)) return false;
  const cards = cardsMap(board);
  board.transact(() => {
    for (const [cardId, entry] of cards) {
      if (entry instanceof Y.Map && entry.get('columnId') === id) cards.delete(cardId);
    }
    columns.delete(id);
  }, origin);
  return true;
}

/** Adds a card at the end of a column. Throws on a bad or existing id, or a missing column. */
export function addCard(
  board: Y.Doc,
  card: { id: string; columnId: string; title: string },
  origin: unknown,
  random: () => number = Math.random,
): void {
  requireId(card.id, 'card');
  const cards = cardsMap(board);
  if (cards.has(card.id)) throw new Error(`card ${card.id} already exists`);
  const column = readBoard(board).columns.find((c) => c.id === card.columnId);
  if (column === undefined) throw new Error(`no column ${card.columnId}`);
  const positions = column.cards.map((c) => c.position);
  board.transact(() => {
    const entry = new Y.Map<unknown>();
    entry.set('title', normaliseBoardTitle(card.title));
    entry.set('columnId', card.columnId);
    entry.set('position', positionAt(positions, positions.length, random));
    cards.set(card.id, entry);
  }, origin);
}

/** Changes a card's title. Returns false if the card doesn't exist. */
export function editCard(
  board: Y.Doc,
  id: string,
  changes: { title: string },
  origin: unknown,
): boolean {
  const entry = cardsMap(board).get(id);
  if (!(entry instanceof Y.Map)) return false;
  board.transact(() => entry.set('title', normaliseBoardTitle(changes.title)), origin);
  return true;
}

/** Deletes a card. Returns false if it doesn't exist. */
export function deleteCard(board: Y.Doc, id: string, origin: unknown): boolean {
  const cards = cardsMap(board);
  if (!cards.has(id)) return false;
  board.transact(() => cards.delete(id), origin);
  return true;
}

/**
 * Moves a card to slot `index` of a column, counted among the column's other cards as this replica
 * shows them (0 is the top; past the end is the bottom). One write of `columnId` and `position`.
 * Returns false if the card or the column doesn't exist.
 */
export function moveCard(
  board: Y.Doc,
  id: string,
  target: { columnId: string; index: number },
  origin: unknown,
  random: () => number = Math.random,
): boolean {
  const entry = cardsMap(board).get(id);
  if (!(entry instanceof Y.Map)) return false;
  const column = readBoard(board).columns.find((c) => c.id === target.columnId);
  if (column === undefined) return false;
  const others = column.cards.filter((card) => card.id !== id);
  const index = Math.max(0, Math.min(Math.trunc(target.index), others.length));
  // Recovered cards shown at the top of the first column keep their old column's keys, so the
  // new key is placed among the column's own cards; a slot among the recovered ones means "top".
  const own = others.filter((card) => !card.recovered);
  const ownIndex = Math.max(0, index - (others.length - own.length));
  const position = positionAt(
    own.map((card) => card.position),
    ownIndex,
    random,
  );
  board.transact(() => {
    entry.set('columnId', target.columnId);
    entry.set('position', position);
  }, origin);
  return true;
}
