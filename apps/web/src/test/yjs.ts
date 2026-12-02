import * as Y from 'yjs';

/**
 * Brings two docs to the same state the way the sync protocol does: each side
 * sends only what the other is missing, computed from the other's state vector.
 */
export function exchangeUpdates(a: Y.Doc, b: Y.Doc): void {
  const missingInB = Y.encodeStateAsUpdate(a, Y.encodeStateVector(b));
  const missingInA = Y.encodeStateAsUpdate(b, Y.encodeStateVector(a));
  Y.applyUpdate(b, missingInB, 'remote');
  Y.applyUpdate(a, missingInA, 'remote');
}

/** A doc with a fixed clientID so tie-breaks between concurrent edits are reproducible. */
export function docWithClientId(clientID: number): Y.Doc {
  const doc = new Y.Doc();
  doc.clientID = clientID;
  return doc;
}

/**
 * Delivers every update each doc has emitted to every other doc, round after round, until a round
 * produces nothing new; returns the number of rounds. One round is not a full exchange: applying
 * remote updates can emit new ones (Yjs's formatting clean-up deletes redundant format markers, and
 * every applied update is re-emitted), and a real client sends those on as well (D43).
 */
export function exchangeUntilQuiet(
  docs: Y.Doc[],
  outboxes: Uint8Array[][],
  options: { reverse?: boolean; maxRounds?: number } = {},
): number {
  const maxRounds = options.maxRounds ?? 10;
  const delivered = outboxes.map(() => 0);
  for (let round = 1; round <= maxRounds; round += 1) {
    const batches = outboxes.map((box, i) => box.slice(delivered[i] ?? 0));
    if (batches.every((batch) => batch.length === 0)) return round - 1;
    batches.forEach((batch, i) => {
      delivered[i] = (delivered[i] ?? 0) + batch.length;
    });
    docs.forEach((receiver, to) => {
      batches.forEach((batch, from) => {
        if (from === to) return;
        const ordered = options.reverse === true ? [...batch].reverse() : batch;
        for (const update of ordered) Y.applyUpdate(receiver, update, 'remote');
      });
    });
  }
  throw new Error(`the exchange did not settle in ${String(maxRounds)} rounds`);
}
