/**
 * Transaction origins. Every local mutation of shared data passes one of these to
 * `doc.transact(fn, origin)`, so undo managers can track local changes only (CLAUDE.md, Yjs rules).
 * TipTap's own edits use the y-prosemirror plugin key as their origin.
 */
export const LOCAL_ORIGIN = 'knitpad:local';
