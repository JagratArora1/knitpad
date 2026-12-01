import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import type { SyncServer } from './server.ts';
import { connect, flushed, startServer, tokenFor } from './test/harness.ts';

const WORKSPACE = 'workspace-01';

/**
 * Two real providers (Node 24's global WebSocket) through a real server on port 0 (M2): concurrent
 * edits converge to the same document on both sides, and presence (awareness) crosses over.
 */
describe('two clients through the sync server', () => {
  let server: SyncServer;
  let url: string;

  beforeAll(async () => {
    ({ server, url } = await startServer());
  });
  afterAll(async () => {
    await server.stop();
  });

  it('converge after concurrent edits to the same text', { timeout: 15_000 }, async () => {
    const name = `ws/${WORKSPACE}/note/converge-0001`;
    const a = await connect(url, name, await tokenFor(WORKSPACE, 'editor', 'user-a'));
    const b = await connect(url, name, await tokenFor(WORKSPACE, 'editor', 'user-b'));

    a.doc.getText('content').insert(0, 'shared start');
    await flushed(a);
    await expect.poll(() => b.doc.getText('content').toJSON()).toBe('shared start');

    // Both edit at once, without waiting for each other.
    a.doc.transact(() => {
      a.doc.getText('content').insert(0, 'A: ');
      a.doc.getText('content').delete(3, 6); // removes "shared"
    });
    b.doc.transact(() => {
      b.doc.getText('content').insert(b.doc.getText('content').length, ' (B was here)');
      b.doc.getMap('meta').set('title', 'From B');
    });
    await Promise.all([flushed(a), flushed(b)]);

    const sameState = () =>
      Y.encodeStateVector(a.doc).toString() === Y.encodeStateVector(b.doc).toString();
    await expect.poll(sameState).toBe(true);
    expect(a.doc.getText('content').toJSON()).toBe(b.doc.getText('content').toJSON());
    expect(a.doc.getText('content').toJSON()).toBe('A:  start (B was here)');
    expect(a.doc.getMap('meta').get('title')).toBe('From B');
    a.provider.destroy();
    b.provider.destroy();
  });

  it("carries one client's presence to the other", { timeout: 20_000 }, async () => {
    const name = `ws/${WORKSPACE}/note/presence-0001`;
    const a = await connect(url, name, await tokenFor(WORKSPACE, 'editor', 'user-a'));
    const b = await connect(url, name, await tokenFor(WORKSPACE, 'editor', 'user-b'));
    a.provider.setAwarenessField('user', { id: 'user-a', name: 'Jade Heron', color: '#047857' });

    const seenByB = () =>
      [...(b.provider.awareness?.getStates().values() ?? [])].some(
        (state) => (state['user'] as { name?: string } | undefined)?.name === 'Jade Heron',
      );
    await expect.poll(seenByB, { timeout: 5000 }).toBe(true);

    // When A leaves, B stops seeing A.
    a.provider.destroy();
    await expect.poll(seenByB, { timeout: 15_000 }).toBe(false);
    b.provider.destroy();
  });
});
