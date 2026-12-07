import type { Page } from '@playwright/test';

/**
 * Hocuspocus's SyncStatus message (type 8): the server's answer to an update, 1 if it applied the
 * update and 0 if it didn't. Hocuspocus 4 answers 0 to every update from a read-only connection.
 */
const SYNC_STATUS = 8;

/** Reads a lib0 varUint at `offset`; null if the frame ends first. */
function readVarUint(frame: Uint8Array, at: { offset: number }): number | null {
  let value = 0;
  for (let shift = 0; shift < 53; shift += 7) {
    const byte = frame[at.offset];
    if (byte === undefined) return null;
    at.offset += 1;
    value += (byte & 0x7f) * 2 ** shift;
    if (byte < 0x80) return value;
  }
  return null;
}

/**
 * The document a frame refuses an update for, or null if the frame is anything else. A Hocuspocus
 * frame starts with the document's name (a varString), then the message type (a varUint); a
 * SyncStatus frame ends with one more varUint.
 */
export function refusedDocument(frame: Uint8Array): string | null {
  const at = { offset: 0 };
  const length = readVarUint(frame, at);
  if (length === null || at.offset + length > frame.length) return null;
  const name = new TextDecoder().decode(frame.subarray(at.offset, at.offset + length));
  at.offset += length;
  if (readVarUint(frame, at) !== SYNC_STATUS) return null;
  return readVarUint(frame, at) === 0 && at.offset === frame.length ? name : null;
}

/**
 * Counts, per document, the updates the sync server refused to apply, as this page's WebSockets
 * receive the answers. Call it before the page opens its socket.
 */
export function watchRefusedUpdates(page: Page): (documentName: string) => number {
  const counts = new Map<string, number>();
  page.on('websocket', (socket) => {
    socket.on('framereceived', ({ payload }) => {
      if (typeof payload === 'string') return;
      const refused = refusedDocument(payload);
      if (refused !== null) counts.set(refused, (counts.get(refused) ?? 0) + 1);
    });
  });
  return (documentName) => counts.get(documentName) ?? 0;
}
