import { NOTE_FIELDS } from '@knitpad/shared';
import * as Y from 'yjs';

/**
 * A large, realistic note for performance tests (M7 box 1, D59): `blocks` text blocks of prose,
 * with a heading every 25 blocks and a three-item bullet list every 40, written straight into a
 * note's Y.Doc in the layout the editor's Yjs binding uses. Seeded, so every run gets the same
 * note. The last block is `LARGE_NOTE_END`, so a test can tell when all of it has rendered.
 */

export const LARGE_NOTE_END = 'End of the large note.';

const WORDS = (
  'the a sync note board launch review offline device editor merge change team draft plan ' +
  'design release checklist server client update history version search block paragraph ' +
  'thursday morning budget travel garden reading meeting question answer idea list item ' +
  'quick careful local first collaborative reliable measured small large every each other'
).split(' ');

/** mulberry32: a small seeded PRNG. */
function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function sentence(next: () => number, minWords: number, maxWords: number): string {
  const count = minWords + Math.floor(next() * (maxWords - minWords + 1));
  const words = Array.from({ length: count }, () => WORDS[Math.floor(next() * WORDS.length)]);
  const text = words.join(' ');
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}.`;
}

function textBlock(name: 'paragraph' | 'heading', text: string): Y.XmlElement {
  const element = new Y.XmlElement(name);
  if (name === 'heading') {
    // y-prosemirror keeps node attributes with their JSON types: a heading's level is a number,
    // which Yjs's default typing of XML attributes (strings) doesn't cover.
    (element as unknown as Y.XmlElement<{ level: number }>).setAttribute('level', 2);
  }
  element.insert(0, [new Y.XmlText(text)]);
  return element;
}

/**
 * Appends `blocks` text blocks to the note, `perTransaction` blocks per Yjs transaction (so the
 * stored history is many updates, as typing makes, not one).
 */
export function fillLargeNote(
  note: Y.Doc,
  options: { blocks: number; seed: number; perTransaction?: number; origin?: unknown },
): void {
  const next = random(options.seed);
  const perTransaction = options.perTransaction ?? 100;
  const content = note.getXmlFragment(NOTE_FIELDS.content);
  let written = 0;
  while (written < options.blocks) {
    note.transact(() => {
      const elements: Y.XmlElement[] = [];
      const stop = Math.min(options.blocks, written + perTransaction);
      while (written < stop) {
        const remaining = stop - written;
        if (written === options.blocks - 1) {
          elements.push(textBlock('paragraph', LARGE_NOTE_END));
          written += 1;
        } else if (written % 25 === 0) {
          elements.push(textBlock('heading', sentence(next, 2, 5)));
          written += 1;
        } else if (written % 40 === 1 && remaining >= 3 && options.blocks - written > 3) {
          const list = new Y.XmlElement('bulletList');
          list.insert(
            0,
            Array.from({ length: 3 }, () => {
              const item = new Y.XmlElement('listItem');
              item.insert(0, [textBlock('paragraph', sentence(next, 4, 10))]);
              return item;
            }),
          );
          elements.push(list);
          written += 3;
        } else {
          elements.push(textBlock('paragraph', sentence(next, 12, 40)));
          written += 1;
        }
      }
      content.insert(content.length, elements);
    }, options.origin);
  }
}
