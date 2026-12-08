import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RATE_LIMITED, type SyncServer } from './server.ts';
import { connect, flushed, startServer, tokenFor } from './test/harness.ts';

const WORKSPACE = 'workspace-01';
const EDITS = 200;
/** A text of this test's own: the server doesn't read document fields. */
const TEXT = 'flood';

/**
 * The per-socket message rate limit (M7, D60) through a real server: a client that floods is
 * closed with 4429, a well-behaved client on the same document isn't, and the flooding client's
 * edits all arrive once it has reconnected and resynced.
 */
describe('message rate limit on the sync server', () => {
  let server: SyncServer;
  let url: string;

  beforeAll(async () => {
    ({ server, url } = await startServer(':memory:', {
      SYNC_MESSAGES_PER_SECOND: '20',
      SYNC_MESSAGE_BURST: '20',
    }));
  });
  afterAll(async () => {
    await server.stop();
  });

  it(
    'closes a flooding socket, keeps the others, and loses no edit',
    { timeout: 20_000 },
    async () => {
      const name = `ws/${WORKSPACE}/note/flood-0001`;
      const flooder = await connect(url, name, await tokenFor(WORKSPACE, 'editor', 'user-a'));
      const reader = await connect(url, name, await tokenFor(WORKSPACE, 'editor', 'user-b'));
      const closes: number[] = [];
      flooder.provider.on('close', ({ event }: { event: { code: number } }) => {
        closes.push(event.code);
      });
      let readerClosed = false;
      reader.provider.on('close', () => {
        readerClosed = true;
      });

      // Each transaction is one update message: 200 at once, ten times the burst.
      const text = flooder.doc.getText(TEXT);
      for (let i = 0; i < EDITS; i++) text.insert(text.length, `${String(i)};`);
      await expect.poll(() => closes).toContain(RATE_LIMITED.code);

      // The provider reconnects after its backoff and the sync handshake sends what the server
      // lacks, in one message: every edit reaches the other client.
      await expect
        .poll(() => reader.doc.getText(TEXT).toJSON(), { timeout: 10_000 })
        .toBe(text.toJSON());
      await flushed(flooder, 10_000);
      expect(readerClosed).toBe(false);

      flooder.provider.destroy();
      reader.provider.destroy();
    },
  );
});
