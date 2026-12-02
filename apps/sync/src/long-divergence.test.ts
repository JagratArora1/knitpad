import { performance } from 'node:perf_hooks';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import type { SyncServer } from './server.ts';
import { connect, flushed, startServer, tokenFor, type Client } from './test/harness.ts';

const WORKSPACE = 'workspace-01';

/** `count` edits on one client, one transaction each, like typing: mostly inserts, some deletes. */
function edit(client: Client, count: number, tag: string): void {
  const text = client.doc.getText('content');
  for (let i = 0; i < count; i += 1) {
    if (i % 5 === 4 && text.length > 3) text.delete((i * 7) % (text.length - 2), 2);
    else text.insert((i * 13) % (text.length + 1), `${tag}${String(i % 10)}`);
  }
}

const sameState = (a: Client, b: Client) =>
  Y.encodeStateVector(a.doc).join(',') === Y.encodeStateVector(b.doc).join(',');

/**
 * M3 long divergence (D46): A goes offline while B makes 600 edits; A makes 25 of its own. When A
 * reconnects, both converge, and the time from reconnecting to converged is measured. The
 * benchmark with repetitions and sizes is `npm run bench:reconnect` (bench/reconnect-sync.ts).
 */
describe('a client that was offline through many remote edits', () => {
  let server: SyncServer;
  let url: string;

  beforeAll(async () => {
    ({ server, url } = await startServer());
  });
  afterAll(async () => {
    await server.stop();
  });

  it('converges after reconnecting, in seconds at most', { timeout: 30_000 }, async () => {
    const name = `ws/${WORKSPACE}/note/divergence-01`;
    const a = await connect(url, name, await tokenFor(WORKSPACE, 'editor', 'user-a'));
    const b = await connect(url, name, await tokenFor(WORKSPACE, 'editor', 'user-b'));
    a.doc.getText('content').insert(0, 'shared start ');
    await flushed(a);
    await expect.poll(() => b.doc.getText('content').toJSON()).toBe('shared start ');

    a.provider.disconnect();
    await expect.poll(() => a.provider.configuration.websocketProvider.status).toBe('disconnected');
    edit(b, 600, 'b');
    edit(a, 25, 'a');
    await flushed(b);
    expect(sameState(a, b)).toBe(false);

    const started = performance.now();
    await a.provider.connect();
    await expect.poll(() => sameState(a, b), { timeout: 20_000, interval: 5 }).toBe(true);
    const reconnectMs = performance.now() - started;

    expect(a.doc.getText('content').toJSON()).toBe(b.doc.getText('content').toJSON());
    expect(a.doc.getText('content').toJSON()).toContain('a');
    expect(a.provider.hasUnsyncedChanges).toBe(false);
    // A loose bound for slow CI machines; the benchmark records the real numbers.
    expect(reconnectMs).toBeLessThan(10_000);
    a.provider.destroy();
    b.provider.destroy();
  });
});
