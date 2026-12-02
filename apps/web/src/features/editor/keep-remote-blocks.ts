import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { ySyncPluginKey } from '@tiptap/y-tiptap';

/** Whether a transaction came from Yjs: a remote change, or an undo or redo replayed from Yjs. */
function fromYjs(meta: unknown): boolean {
  return (
    typeof meta === 'object' &&
    meta !== null &&
    (meta as { isChangeOrigin?: unknown }).isChangeOrigin === true
  );
}

/**
 * Keeps TipTap's "clear document" rule away from changes that arrive through Yjs (M3, D43).
 *
 * The rule (`clearDocument` in @tiptap/core 3.33.0's keymap extension) turns every block into a
 * paragraph when a transaction leaves a fully selected document without text: it assumes the
 * person pressed select-all and delete. A remote change can meet the same conditions, for example
 * when someone has an empty note fully selected while a collaborator adds empty lines. The rule
 * then rewrites the local view but not the shared doc (the binding ignores changes made while it
 * applies remote ones), so the editor shows paragraphs where everyone else has a heading, and the
 * next local keystroke writes that loss back for everyone. Found by the editor property test.
 *
 * The rule skips transactions marked `preventClearDocument`, so this marks Yjs-originated ones.
 * `filterTransaction` runs before the transaction is applied, so the mark is in place when the
 * rule's `appendTransaction` looks for it, whatever the plugin order.
 */
export const KeepRemoteBlocks = Extension.create({
  name: 'keepRemoteBlocks',
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey('keepRemoteBlocks'),
        filterTransaction: (tr) => {
          if (fromYjs(tr.getMeta(ySyncPluginKey))) tr.setMeta('preventClearDocument', true);
          return true;
        },
      }),
    ];
  },
});
