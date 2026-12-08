import {
  AUTO_VERSION_INTERVAL_MS,
  MAX_NAMED_VERSIONS,
  NOTE_FIELDS,
  parseVersionReply,
  type VersionReply,
  type VersionRequest,
} from '@knitpad/shared';
import { afterEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { createSqliteStore } from '../store/sqlite-store.ts';
import { connect, flushed, startServer, tokenFor, type Client } from '../test/harness.ts';
import { createVersionService } from './version-service.ts';

const NOTE = 'ws/workspace-01/note/note-0001';
const WORKSPACE_INDEX = 'ws/workspace-01/workspace/workspace-01';

function noteState(text: string): Uint8Array {
  const doc = new Y.Doc();
  doc.getText('t').insert(0, text);
  return Y.encodeStateAsUpdate(doc);
}

describe('version service', () => {
  it('saves automatic versions when due, never twice for the same state, then prunes', async () => {
    const store = createSqliteStore(':memory:');
    let now = 1_000_000;
    const service = createVersionService({ store, now: () => now });

    expect(await service.afterStore(NOTE, noteState('a'), false)).toBe(true); // the first
    now += 1_000;
    const ab = noteState('ab');
    expect(await service.afterStore(NOTE, ab, false)).toBe(false); // too soon
    expect(await service.afterStore(NOTE, ab, true)).toBe(true); // everyone left
    expect(await service.afterStore(NOTE, ab, true)).toBe(false); // unchanged
    now += AUTO_VERSION_INTERVAL_MS;
    expect(await service.afterStore(NOTE, noteState('abc'), false)).toBe(true);
    // All three within the same hour: retention keeps the newest of the hour only.
    expect(await store.listVersions(NOTE)).toHaveLength(1);
    expect(await service.afterStore(WORKSPACE_INDEX, noteState('x'), true)).toBe(false);
    await store.close();
  });

  it('refuses to name a version for viewers, without a name, or past the limit', async () => {
    const store = createSqliteStore(':memory:');
    const service = createVersionService({ store });
    const connection = { name: NOTE, readOnly: false, state: () => noteState('a') };
    const create = (label: string, readOnly = false) =>
      service.handle({ t: 'versions/create', req: 'r', label }, { ...connection, readOnly });

    expect((await create('Draft', true)).reply).toEqual({
      t: 'versions/error',
      req: 'r',
      error: 'read-only',
    });
    expect((await create('   ')).reply).toMatchObject({ error: 'invalid' });
    for (let i = 0; i < MAX_NAMED_VERSIONS; i += 1) {
      expect((await create(`v${String(i)}`)).changed).toBe(true);
    }
    expect((await create('one too many')).reply).toMatchObject({ error: 'limit' });
    const listed = await service.handle({ t: 'versions/list', req: 'r' }, connection);
    expect(listed.reply).toMatchObject({ t: 'versions/list' });
    await store.close();
  });
});

describe('versions over the WebSocket', { timeout: 20_000 }, () => {
  const cleanups: (() => Promise<void> | void)[] = [];
  afterEach(async () => {
    for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
  });

  async function client(url: string, role: 'editor' | 'viewer', name = NOTE): Promise<Client> {
    const c = await connect(url, name, await tokenFor('workspace-01', role));
    cleanups.push(() => c.provider.destroy());
    return c;
  }

  /** Every version message `c` receives, in order. */
  function inbox(c: Client): VersionReply[] {
    const received: VersionReply[] = [];
    c.provider.on('stateless', ({ payload }: { payload: string }) => {
      const reply = parseVersionReply(payload);
      if (reply !== null) received.push(reply);
    });
    return received;
  }

  async function ask(c: Client, received: VersionReply[], request: VersionRequest) {
    c.provider.sendStateless(JSON.stringify(request));
    const start = Date.now();
    for (;;) {
      const reply = received.find((r) => 'req' in r && r.req === request.req);
      if (reply !== undefined) return reply;
      if (Date.now() - start > 5_000) throw new Error(`no reply to ${request.t}`);
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  }

  it('names a version, tells everyone, lists it, and serves its state; viewers only read', async () => {
    const { server, url } = await startServer();
    cleanups.push(() => server.stop());
    const editor = await client(url, 'editor');
    const viewer = await client(url, 'viewer');
    const editorInbox = inbox(editor);
    const viewerInbox = inbox(viewer);

    editor.doc.getXmlFragment(NOTE_FIELDS.content).insert(0, [new Y.XmlText('Hello')]);
    await flushed(editor);

    const created = await ask(editor, editorInbox, {
      t: 'versions/create',
      req: 'c1',
      label: ' Before review ',
    });
    expect(created).toMatchObject({ t: 'versions/created', version: { label: 'Before review' } });
    await expect.poll(() => viewerInbox.some((r) => r.t === 'versions/changed')).toBe(true);

    const refused = await ask(viewer, viewerInbox, { t: 'versions/create', req: 'c2', label: 'x' });
    expect(refused).toMatchObject({ t: 'versions/error', error: 'read-only' });

    const listed = await ask(viewer, viewerInbox, { t: 'versions/list', req: 'l1' });
    if (listed.t !== 'versions/list' || created.t !== 'versions/created') throw new Error('shape');
    expect(listed.versions.map((v) => v.id)).toContain(created.version.id);

    const fetched = await ask(viewer, viewerInbox, {
      t: 'versions/get',
      req: 'g1',
      id: created.version.id,
    });
    if (fetched.t !== 'versions/state' || fetched.state === null) throw new Error('no state');
    const copy = new Y.Doc();
    Y.applyUpdate(copy, Buffer.from(fetched.state, 'base64'));
    expect(copy.getXmlFragment(NOTE_FIELDS.content).toJSON()).toBe('Hello');

    const missing = await ask(viewer, viewerInbox, {
      t: 'versions/get',
      req: 'g2',
      id: 'nope-1234',
    });
    expect(missing).toMatchObject({ t: 'versions/state', state: null });
  });

  it('saves an automatic version when the last person leaves', async () => {
    const { server, url } = await startServer();
    cleanups.push(() => server.stop());
    const first = await connect(url, NOTE, await tokenFor('workspace-01', 'editor'));
    first.doc.getXmlFragment(NOTE_FIELDS.content).insert(0, [new Y.XmlText('Draft')]);
    await flushed(first);
    first.provider.destroy();

    const later = await client(url, 'viewer');
    const laterInbox = inbox(later);
    await expect
      .poll(async () => {
        const reply = await ask(later, laterInbox, {
          t: 'versions/list',
          req: crypto.randomUUID(),
        });
        return reply.t === 'versions/list' ? reply.versions.filter((v) => v.kind === 'auto') : [];
      })
      .not.toHaveLength(0);
  });
});
