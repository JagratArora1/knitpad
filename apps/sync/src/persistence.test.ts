import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { connect, flushed, startServer, tokenFor } from './test/harness.ts';

const WORKSPACE = 'workspace-01';
const DOC = `ws/${WORKSPACE}/note/note-0001`;
const dir = mkdtempSync(join(tmpdir(), 'knitpad-persist-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe('sync server persistence', () => {
  it('keeps a document across a server restart', { timeout: 20_000 }, async () => {
    const sqlitePath = join(dir, 'restart.sqlite');
    const token = await tokenFor(WORKSPACE, 'editor');

    const first = await startServer(sqlitePath);
    const writer = await connect(first.url, DOC, token);
    writer.doc.getText('content').insert(0, 'written before the restart');
    await flushed(writer);
    writer.provider.destroy();
    // stop() flushes Hocuspocus's debounced store before closing the database.
    await first.server.stop();

    const second = await startServer(sqlitePath);
    const reader = await connect(second.url, DOC, token);
    expect(reader.doc.getText('content').toJSON()).toBe('written before the restart');
    reader.provider.destroy();
    await second.server.stop();
  });
});
