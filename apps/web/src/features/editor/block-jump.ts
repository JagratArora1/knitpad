import { Extension, type Editor } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

/**
 * Opening a search result at its block (M6 box 4, D58): find the note's n-th text block, put the
 * cursor at its start, scroll it to the middle of the screen and highlight it for a moment. Text
 * blocks are counted as the search chunks count them (`features/search/chunks.ts`): paragraphs,
 * headings and code blocks in document order, wherever they sit.
 */

const blockJumpKey = new PluginKey<DecorationSet>('knitpad-block-jump');

/** How long the highlight stays. */
export const HIGHLIGHT_MS = 2_000;

interface Range {
  readonly from: number;
  readonly to: number;
}

export const BlockJump = Extension.create({
  name: 'blockJump',
  addProseMirrorPlugins() {
    return [
      new Plugin<DecorationSet>({
        key: blockJumpKey,
        state: {
          init: () => DecorationSet.empty,
          apply(tr, highlight) {
            const meta = tr.getMeta(blockJumpKey) as Range | null | undefined;
            if (meta === null) return DecorationSet.empty;
            if (meta !== undefined) {
              return DecorationSet.create(tr.doc, [
                Decoration.node(meta.from, meta.to, { class: 'kp-search-hit' }),
              ]);
            }
            return highlight.map(tr.mapping, tr.doc);
          },
        },
        props: {
          decorations: (state) => blockJumpKey.getState(state),
        },
      }),
    ];
  },
});

/** The n-th text block's range, or null if the note has fewer. */
export function textBlockRange(doc: ProseMirrorNode, index: number): Range | null {
  let seen = 0;
  let found: Range | null = null;
  doc.descendants((node, pos) => {
    if (found !== null) return false;
    if (!node.isTextblock) return true;
    if (seen === index) found = { from: pos, to: pos + node.nodeSize };
    seen += 1;
    return false;
  });
  return found;
}

/**
 * Moves to the n-th text block and highlights it; false if the note has no such block (yet: the
 * Yjs binding fills the editor just after it mounts).
 */
export function jumpToBlock(editor: Editor, index: number): boolean {
  if (editor.isDestroyed) return false;
  const { view } = editor;
  const range = textBlockRange(view.state.doc, index);
  if (range === null) return false;
  const tr = view.state.tr
    .setSelection(TextSelection.near(view.state.doc.resolve(range.from + 1)))
    .setMeta(blockJumpKey, range)
    .setMeta('addToHistory', false);
  view.dispatch(tr);
  view.focus();
  const element = view.nodeDOM(range.from);
  if (element instanceof HTMLElement) element.scrollIntoView({ block: 'center' });
  window.setTimeout(() => {
    if (!editor.isDestroyed) view.dispatch(view.state.tr.setMeta(blockJumpKey, null));
  }, HIGHLIGHT_MS);
  return true;
}
