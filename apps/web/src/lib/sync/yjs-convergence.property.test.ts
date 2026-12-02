import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { propertyParams } from '../../test/property.ts';
import { docWithClientId } from '../../test/yjs.ts';

/**
 * M3 property tests on raw Yjs (D42): 2 to 4 replicas make random edits to a text, a map and an
 * array, and exchange updates through a lossy network: any pair may never talk (a partition), and
 * each delivery picks any of the sender's updates in any order, with duplicates. Afterwards a
 * full exchange must leave every replica identical, with nothing pending, and re-applying every
 * update must change nothing.
 */

const REMOTE = 'remote';
const KEYS = ['title', 'status', 'owner'] as const;

type Op =
  | { kind: 'textInsert'; at: number; pos: number; text: string }
  | { kind: 'textDelete'; at: number; pos: number; len: number }
  | { kind: 'mapSet'; at: number; key: string; value: string | number | null }
  | { kind: 'mapDelete'; at: number; key: string }
  | { kind: 'arrayInsert'; at: number; pos: number; values: number[] }
  | { kind: 'arrayDelete'; at: number; pos: number; len: number }
  /** Delivers some of `from`'s updates to `to`: `picks` index its outbox, in any order, repeats allowed. */
  | { kind: 'deliver'; from: number; to: number; picks: number[] };

interface Scenario {
  replicas: number;
  ops: Op[];
  /** Whether the final full exchange sends each outbox newest first (dependencies arrive late). */
  reverseFinal: boolean;
}

const replica = fc.nat({ max: 3 });
const position = fc.nat({ max: 1000 });
const text = fc.string({
  unit: fc.constantFrom('a', 'b', 'c', ' ', 'é', '漢', '🧶'),
  minLength: 1,
  maxLength: 4,
});

const op: fc.Arbitrary<Op> = fc.oneof(
  {
    weight: 4,
    arbitrary: fc.record({ kind: fc.constant('textInsert'), at: replica, pos: position, text }),
  },
  {
    weight: 2,
    arbitrary: fc.record({
      kind: fc.constant('textDelete'),
      at: replica,
      pos: position,
      len: fc.integer({ min: 1, max: 5 }),
    }),
  },
  {
    weight: 2,
    arbitrary: fc.record({
      kind: fc.constant('mapSet'),
      at: replica,
      key: fc.constantFrom(...KEYS),
      value: fc.oneof(fc.string({ maxLength: 3 }), fc.integer(), fc.constant(null)),
    }),
  },
  {
    weight: 1,
    arbitrary: fc.record({
      kind: fc.constant('mapDelete'),
      at: replica,
      key: fc.constantFrom(...KEYS),
    }),
  },
  {
    weight: 2,
    arbitrary: fc.record({
      kind: fc.constant('arrayInsert'),
      at: replica,
      pos: position,
      values: fc.array(fc.integer({ min: 0, max: 99 }), { minLength: 1, maxLength: 3 }),
    }),
  },
  {
    weight: 1,
    arbitrary: fc.record({
      kind: fc.constant('arrayDelete'),
      at: replica,
      pos: position,
      len: fc.integer({ min: 1, max: 3 }),
    }),
  },
  {
    weight: 4,
    arbitrary: fc.record({
      kind: fc.constant('deliver'),
      from: replica,
      to: replica,
      picks: fc.array(fc.nat(), { maxLength: 8 }),
    }),
  },
);

const scenario: fc.Arbitrary<Scenario> = fc.record({
  replicas: fc.integer({ min: 2, max: 4 }),
  ops: fc.array(op, { maxLength: 60 }),
  reverseFinal: fc.boolean(),
});

/** Replicas with fixed client IDs, each recording every update it emits (local or relayed). */
function network(count: number) {
  const docs = Array.from({ length: count }, (_, i) => docWithClientId(i + 1));
  const outboxes: Uint8Array[][] = docs.map(() => []);
  docs.forEach((doc, i) => {
    doc.on('update', (update: Uint8Array) => outboxes[i]?.push(update));
  });
  return { docs, outboxes };
}

function at<T>(items: readonly T[], index: number): T {
  const item = items[index % items.length];
  if (item === undefined) throw new Error('empty list');
  return item;
}

function apply(docs: Y.Doc[], outboxes: Uint8Array[][], step: Op): void {
  if (step.kind === 'deliver') {
    const from = step.from % docs.length;
    const to = step.to % docs.length;
    const box = at(outboxes, from);
    if (from === to || box.length === 0) return;
    // Snapshot the outbox: the receiver may relay into its own, never into the sender's.
    const sent = [...box];
    for (const pick of step.picks) Y.applyUpdate(at(docs, to), at(sent, pick), REMOTE);
    return;
  }
  const doc = at(docs, step.at);
  const content = doc.getText('content');
  const meta = doc.getMap('meta');
  const items = doc.getArray<number>('items');
  switch (step.kind) {
    case 'textInsert':
      content.insert(step.pos % (content.length + 1), step.text);
      return;
    case 'textDelete': {
      if (content.length === 0) return;
      const pos = step.pos % content.length;
      content.delete(pos, Math.min(step.len, content.length - pos));
      return;
    }
    case 'mapSet':
      meta.set(step.key, step.value);
      return;
    case 'mapDelete':
      meta.delete(step.key);
      return;
    case 'arrayInsert':
      items.insert(step.pos % (items.length + 1), step.values);
      return;
    case 'arrayDelete': {
      if (items.length === 0) return;
      const pos = step.pos % items.length;
      items.delete(pos, Math.min(step.len, items.length - pos));
      return;
    }
  }
}

/** Every replica sends every update it has emitted so far to every other replica. */
function exchangeAll(docs: Y.Doc[], outboxes: Uint8Array[][], reverse: boolean): void {
  const sent = outboxes.map((box) => (reverse ? [...box].reverse() : [...box]));
  docs.forEach((receiver, to) => {
    sent.forEach((updates, from) => {
      if (from === to) return;
      for (const update of updates) Y.applyUpdate(receiver, update, REMOTE);
    });
  });
}

function view(doc: Y.Doc) {
  return {
    content: doc.getText('content').toJSON(),
    meta: doc.getMap('meta').toJSON(),
    items: doc.getArray('items').toJSON(),
  };
}

function run(s: Scenario) {
  const { docs, outboxes } = network(s.replicas);
  for (const step of s.ops) apply(docs, outboxes, step);
  exchangeAll(docs, outboxes, s.reverseFinal);
  return { docs, outboxes };
}

describe('Yjs replicas under partitions, reordering and duplicates (property)', () => {
  it('converge to identical documents after a full exchange, with nothing pending', () => {
    fc.assert(
      fc.property(scenario, (s) => {
        const { docs } = run(s);
        const [first, ...rest] = docs.map(view);
        for (const other of rest) expect(other).toEqual(first);
        const vectors = docs.map((doc) => Y.encodeStateVector(doc).join(','));
        expect(new Set(vectors).size).toBe(1);
        for (const doc of docs) {
          expect(doc.store.pendingStructs).toBeNull();
          expect(doc.store.pendingDs).toBeNull();
        }
      }),
      propertyParams(),
    );
  });

  it('ignore updates they already have: re-applying every update changes nothing', () => {
    fc.assert(
      fc.property(scenario, (s) => {
        const { docs, outboxes } = run(s);
        const before = docs.map((doc) => ({ view: view(doc), vector: Y.encodeStateVector(doc) }));
        const all = outboxes.flat();
        docs.forEach((doc, i) => {
          let changes = 0;
          const count = () => {
            changes += 1;
          };
          doc.on('update', count);
          for (const update of all) Y.applyUpdate(doc, update, REMOTE);
          doc.off('update', count);
          expect(changes).toBe(0);
          expect(view(doc)).toEqual(before[i]?.view);
          expect(Y.encodeStateVector(doc)).toEqual(before[i]?.vector);
        });
      }),
      propertyParams(),
    );
  });
});
