import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HocuspocusProvider } from '@hocuspocus/provider';
import { afterAll, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { loadConfig } from './config.ts';
import { createLogger } from './logger.ts';
import { createSyncServer } from './server.ts';
import { createSqliteStore } from './store/sqlite-store.ts';

const DOC = 'ws/workspace-01/note/note-0001';
const dir = mkdtempSync(join(tmpdir(), 'knitpad-persist-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

async function startServer(sqlitePath: string) {
  const config = loadConfig({ SYNC_HOST: '127.0.0.1', SYNC_PORT: '0', LOG_LEVEL: 'silent' });
  const server = createSyncServer(config, createLogger(config), createSqliteStore(sqlitePath));
  const { port } = await server.start();
  return { server, url: `ws://127.0.0.1:${String(port)}` };
}

/** Connects a client for `DOC` and resolves once its first sync with the server is done. */
function connect(url: string): Promise<{ doc: Y.Doc; provider: HocuspocusProvider }> {
  const doc = new Y.Doc();
  return new Promise((resolve) => {
    const provider = new HocuspocusProvider({
      url,
      name: DOC,
      document: doc,
      onSynced: () => resolve({ doc, provider }),
    });
  });
}

describe('sync server persistence', () => {
  it('keeps a document across a server restart', { timeout: 20_000 }, async () => {
    const sqlitePath = join(dir, 'restart.sqlite');

    const first = await startServer(sqlitePath);
    const writer = await connect(first.url);
    writer.doc.getText('content').insert(0, 'written before the restart');
    // The edit reaches the server once the provider has no unsynced changes left.
    await expect.poll(() => writer.provider.hasUnsyncedChanges, { timeout: 5000 }).toBe(false);
    writer.provider.destroy();
    // stop() flushes Hocuspocus's debounced store before closing the database.
    await first.server.stop();

    const second = await startServer(sqlitePath);
    const reader = await connect(second.url);
    expect(reader.doc.getText('content').toJSON()).toBe('written before the restart');
    reader.provider.destroy();
    await second.server.stop();
  });
});
