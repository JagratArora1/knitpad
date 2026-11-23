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
