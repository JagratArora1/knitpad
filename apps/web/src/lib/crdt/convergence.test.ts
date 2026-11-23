import { BOARD_FIELDS } from '@knitpad/shared';
import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { docWithClientId, exchangeUpdates } from '../../test/yjs.ts';

// M0 smoke test: proves the Yjs dependency works and that replicas which edit
// concurrently while disconnected converge after exchanging updates.
// M3 adds fast-check property tests that generate the operations randomly.
describe('Yjs convergence', () => {
  it('merges concurrent text inserts at the same position without losing either', () => {
    const alice = docWithClientId(1);
    const bob = docWithClientId(2);
    alice.getText('t').insert(0, 'hello');
    exchangeUpdates(alice, bob);

    // Both edit the same spot while offline.
    alice.getText('t').insert(5, ' alice');
    bob.getText('t').insert(5, ' bob');
    exchangeUpdates(alice, bob);

    const merged = alice.getText('t').toJSON();
    expect(bob.getText('t').toJSON()).toBe(merged);
    expect(merged).toContain(' alice');
    expect(merged).toContain(' bob');
    expect(merged.startsWith('hello')).toBe(true);
  });

  it('resolves a concurrent move of one card to a single column (no duplicate card)', () => {
    const alice = docWithClientId(1);
    const bob = docWithClientId(2);
    const card = new Y.Map<string>();
    card.set('title', 'Write the plan');
    card.set('columnId', 'todo');
    alice.getMap<Y.Map<string>>(BOARD_FIELDS.cards).set('card-1', card);
    exchangeUpdates(alice, bob);

    alice.getMap<Y.Map<string>>(BOARD_FIELDS.cards).get('card-1')?.set('columnId', 'doing');
    bob.getMap<Y.Map<string>>(BOARD_FIELDS.cards).get('card-1')?.set('columnId', 'done');
    exchangeUpdates(alice, bob);

    const aliceCards = alice.getMap(BOARD_FIELDS.cards).toJSON();
    expect(bob.getMap(BOARD_FIELDS.cards).toJSON()).toEqual(aliceCards);
    expect(Object.keys(aliceCards)).toEqual(['card-1']);
    expect(['doing', 'done']).toContain(
      alice.getMap<Y.Map<string>>(BOARD_FIELDS.cards).get('card-1')?.get('columnId'),
    );
  });

  it('converges regardless of the order updates arrive in', () => {
    const docs = [docWithClientId(1), docWithClientId(2), docWithClientId(3)];
    const updates: Uint8Array[] = [];
    docs.forEach((doc, i) => {
      doc.on('update', (update: Uint8Array) => updates.push(update));
      doc.getArray<number>('list').push([i]);
      doc.getMap<number>('map').set('winner', i);
    });

    const forward = new Y.Doc();
    const backward = new Y.Doc();
    updates.forEach((update) => {
      Y.applyUpdate(forward, update);
    });
    [...updates].reverse().forEach((update) => {
      Y.applyUpdate(backward, update);
    });

    expect(backward.getArray('list').toJSON()).toEqual(forward.getArray('list').toJSON());
    expect(backward.getMap('map').toJSON()).toEqual(forward.getMap('map').toJSON());
    expect(forward.getArray('list').length).toBe(3);
  });
});
