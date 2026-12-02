import { NOTE_FIELDS } from '@knitpad/shared';
import { Editor } from '@tiptap/core';
import { TextSelection } from '@tiptap/pm/state';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { propertyParams } from '../../test/property.ts';
import { docWithClientId } from '../../test/yjs.ts';
import { noteExtensions } from './extensions.ts';

/**
 * M3 property test on the editor layer (D43): 2 or 3 headless TipTap editors, each bound to its own
 * Y.Doc as in the app, apply random editing commands (typing, deleting ranges, toggling marks,
 * splitting and joining blocks, headings and lists) while their updates travel through the same
 * lossy network as the raw Yjs suite. After a full exchange every editor shows the same document.
 */

const REMOTE = 'remote';
const MARKS = ['bold', 'italic', 'strike', 'code'] as const;
const BLOCKS = ['heading2', 'heading3', 'bulletList', 'orderedList', 'blockquote'] as const;

type Command =
  | { kind: 'type'; at: number; pos: number; text: string }
  | { kind: 'deleteRange'; at: number; from: number; to: number }
  | { kind: 'toggleMark'; at: number; from: number; to: number; mark: (typeof MARKS)[number] }
  | { kind: 'splitBlock'; at: number; pos: number }
  | { kind: 'joinBackward'; at: number; pos: number }
  | { kind: 'toggleBlock'; at: number; pos: number; block: (typeof BLOCKS)[number] }
  | { kind: 'deliver'; from: number; to: number; picks: number[] };

const editorIndex = fc.nat({ max: 2 });
const position = fc.nat({ max: 400 });

const command: fc.Arbitrary<Command> = fc.oneof(
  {
    weight: 5,
    arbitrary: fc.record({
      kind: fc.constant('type'),
      at: editorIndex,
      pos: position,
      text: fc.string({
        unit: fc.constantFrom('a', 'b', ' ', 'é', '🧶'),
        minLength: 1,
        maxLength: 4,
      }),
    }),
  },
  {
    weight: 2,
    arbitrary: fc.record({
      kind: fc.constant('deleteRange'),
      at: editorIndex,
      from: position,
      to: position,
    }),
  },
  {
    weight: 2,
    arbitrary: fc.record({
      kind: fc.constant('toggleMark'),
      at: editorIndex,
      from: position,
      to: position,
      mark: fc.constantFrom(...MARKS),
    }),
  },
  {
    weight: 2,
    arbitrary: fc.record({ kind: fc.constant('splitBlock'), at: editorIndex, pos: position }),
  },
  {
    weight: 1,
    arbitrary: fc.record({ kind: fc.constant('joinBackward'), at: editorIndex, pos: position }),
  },
  {
    weight: 1,
    arbitrary: fc.record({
      kind: fc.constant('toggleBlock'),
      at: editorIndex,
      pos: position,
      block: fc.constantFrom(...BLOCKS),
    }),
  },
  {
    weight: 4,
    arbitrary: fc.record({
      kind: fc.constant('deliver'),
      from: editorIndex,
      to: editorIndex,
      picks: fc.array(fc.nat(), { maxLength: 8 }),
    }),
  },
);

const scenario = fc.record({
  editors: fc.integer({ min: 2, max: 3 }),
  commands: fc.array(command, { maxLength: 30 }),
  reverseFinal: fc.boolean(),
});

function at<T>(items: readonly T[], index: number): T {
  const item = items[index % items.length];
  if (item === undefined) throw new Error('empty list');
  return item;
}

/**
 * The nearest position a caret could be at (any number is mapped into the document). Never inside
 * a surrogate pair: browsers move the caret by whole characters, and a position between the two
 * halves of 🧶 is reachable only through the API, where Yjs and ProseMirror disagree (D43).
 */
function near(editor: Editor, pos: number): number {
  const { doc } = editor.state;
  const p = TextSelection.near(doc.resolve(pos % (doc.content.size + 1))).from;
  const around = p > 0 ? doc.textBetween(p - 1, Math.min(p + 1, doc.content.size)) : '';
  return /^[\uD800-\uDBFF][\uDC00-\uDFFF]$/.test(around) ? p - 1 : p;
}

function run(editor: Editor, step: Exclude<Command, { kind: 'deliver' }>): void {
  switch (step.kind) {
    case 'type': {
      const pos = near(editor, step.pos);
      // A transaction, not insertContent: the text must never be parsed as HTML.
      editor.view.dispatch(editor.state.tr.insertText(step.text, pos));
      return;
    }
    case 'deleteRange': {
      const [from, to] = [near(editor, step.from), near(editor, step.to)].sort((x, y) => x - y);
      if (from === undefined || to === undefined || from === to) return;
      editor.view.dispatch(editor.state.tr.deleteRange(from, to));
      return;
    }
    case 'toggleMark': {
      const [from, to] = [near(editor, step.from), near(editor, step.to)].sort((x, y) => x - y);
      if (from === undefined || to === undefined) return;
      editor.chain().setTextSelection({ from, to }).toggleMark(step.mark).run();
      return;
    }
    case 'splitBlock':
      editor.chain().setTextSelection(near(editor, step.pos)).splitBlock().run();
      return;
    case 'joinBackward': {
      // At the start of a block, so it joins it with the one before.
      const $pos = editor.state.doc.resolve(near(editor, step.pos));
      editor.chain().setTextSelection($pos.start()).joinBackward().run();
      return;
    }
    case 'toggleBlock': {
      const chain = editor.chain().setTextSelection(near(editor, step.pos));
      if (step.block === 'heading2') chain.toggleHeading({ level: 2 }).run();
      else if (step.block === 'heading3') chain.toggleHeading({ level: 3 }).run();
      else if (step.block === 'bulletList') chain.toggleBulletList().run();
      else if (step.block === 'orderedList') chain.toggleOrderedList().run();
      else chain.toggleBlockquote().run();
      return;
    }
  }
}

function network(count: number) {
  const docs = Array.from({ length: count }, (_, i) => docWithClientId(i + 1));
  const outboxes: Uint8Array[][] = docs.map(() => []);
  docs.forEach((doc, i) => {
    doc.on('update', (update: Uint8Array) => outboxes[i]?.push(update));
  });
  const editors = docs.map(
    (doc) =>
      new Editor({ element: document.createElement('div'), extensions: noteExtensions(doc) }),
  );
  return { docs, outboxes, editors };
}

describe('TipTap editors on separate docs (property)', () => {
  // Real editors are slower than raw docs: 200 runs took 10 to 20 s on Jagrat's PC (D43).
  it(
    'show the same document after random commands and a full exchange',
    { timeout: 120_000 },
    () => {
      fc.assert(
        fc.property(scenario, (s) => {
          const { docs, outboxes, editors } = network(s.editors);
          try {
            for (const step of s.commands) {
              if (step.kind === 'deliver') {
                const from = step.from % docs.length;
                const to = step.to % docs.length;
                const sent = [...at(outboxes, from)];
                if (from === to || sent.length === 0) continue;
                for (const pick of step.picks) Y.applyUpdate(at(docs, to), at(sent, pick), REMOTE);
              } else {
                run(at(editors, step.at), step);
              }
            }
            const sent = outboxes.map((box) => (s.reverseFinal ? [...box].reverse() : [...box]));
            docs.forEach((receiver, to) => {
              sent.forEach((updates, from) => {
                if (from !== to)
                  for (const update of updates) Y.applyUpdate(receiver, update, REMOTE);
              });
            });

            const [first, ...rest] = editors.map((editor) => editor.getJSON());
            for (const other of rest) expect(other).toEqual(first);
            // And the shared content matches what the editors show.
            const fragments = docs.map((doc) => doc.getXmlFragment(NOTE_FIELDS.content).toJSON());
            expect(new Set(fragments).size).toBe(1);
          } finally {
            for (const editor of editors) editor.destroy();
          }
        }),
        propertyParams(),
      );
    },
  );
});
