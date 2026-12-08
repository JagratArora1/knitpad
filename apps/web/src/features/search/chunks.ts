import { NOTE_FIELDS } from '@knitpad/shared';
import * as Y from 'yjs';

/**
 * What search indexes (M6 box 2, D57): a note's title and each of its text blocks (paragraphs,
 * headings and code blocks, wherever they sit: in lists, quotes or at the top level), in document
 * order. A block's `index` counts the note's text blocks, so a result can jump to the block.
 */

export type ChunkKind = 'title' | 'block';

export interface Chunk {
  readonly kind: ChunkKind;
  /** The title is -1; text blocks count from 0 in document order. */
  readonly index: number;
  readonly text: string;
}

/** Longest text kept per chunk; the model reads about the first 256 tokens anyway. */
export const MAX_CHUNK_CHARS = 2_000;

/** ProseMirror's text blocks in the note schema (StarterKit, D23): what a person sees as a block. */
const TEXT_BLOCKS = new Set(['paragraph', 'heading', 'codeBlock']);

function textOf(element: Y.XmlElement): string {
  let text = '';
  for (const child of element.toArray()) {
    if (child instanceof Y.XmlText) {
      for (const op of child.toDelta() as { insert?: unknown }[]) {
        if (typeof op.insert === 'string') text += op.insert;
      }
    } else if (child instanceof Y.XmlElement && child.nodeName === 'hardBreak') {
      text += '\n';
    } else if (child instanceof Y.XmlElement) {
      text += textOf(child);
    }
  }
  return text;
}

/** Collapses whitespace runs and trims, so formatting-only edits don't change a chunk. */
export function normaliseChunkText(text: string): string {
  return text.replace(/\s+/g, ' ').trim().slice(0, MAX_CHUNK_CHARS);
}

/** A note's chunks: its title (when it has one), then every non-empty text block. */
export function noteChunks(note: Y.Doc, title: string): Chunk[] {
  const chunks: Chunk[] = [];
  const heading = normaliseChunkText(title);
  if (heading !== '') chunks.push({ kind: 'title', index: -1, text: heading });
  let index = 0;
  const visit = (node: Y.XmlFragment | Y.XmlElement): void => {
    for (const child of node.toArray()) {
      if (!(child instanceof Y.XmlElement)) continue;
      if (TEXT_BLOCKS.has(child.nodeName)) {
        const text = normaliseChunkText(textOf(child));
        if (text !== '') chunks.push({ kind: 'block', index, text });
        index += 1;
      } else {
        visit(child);
      }
    }
  };
  visit(note.getXmlFragment(NOTE_FIELDS.content));
  return chunks;
}
