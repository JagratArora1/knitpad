import 'fake-indexeddb/auto';
import { AUTO_VERSION_INTERVAL_MS, MAX_NAMED_VERSIONS, type VersionReply } from '@knitpad/shared';
import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import type { MessageChannel } from '../sync/sync-client.ts';
import { localVersionSource } from './local-versions.ts';
import { serverVersionSource, VersionRequestError } from './version-source.ts';

const NOTE = 'ws/workspace-01/note/note-0001';

function textDoc(text: string): Y.Doc {
  const doc = new Y.Doc();
  doc.getText('t').insert(0, text);
  return doc;
}

describe('local versions (IndexedDB)', () => {
  it('names versions, lists them newest first, serves their state, and tells listeners', async () => {
    const indexedDB = new IDBFactory();
    let now = 1_000;
    const doc = textDoc('first');
    const source = localVersionSource(NOTE, {
      state: () => Y.encodeStateAsUpdate(doc),
      indexedDB,
      now: () => now,
    });
    let heard = 0;
    const stop = source.subscribe(() => (heard += 1));

    const first = await source.create('  First draft ');
    now += 1;
    doc.getText('t').insert(5, ' and second');
    const second = await source.create('Second');
    expect(first.label).toBe('First draft');
    expect((await source.list()).map((v) => v.label)).toEqual(['Second', 'First draft']);
    expect(heard).toBe(2);

    const restored = new Y.Doc();
    const state = await source.get(first.id);
    if (state === null) throw new Error('missing');
    Y.applyUpdate(restored, state);
    expect(restored.getText('t').toJSON()).toBe('first');
    expect(await source.get('version-missing')).toBeNull();
    expect(second.kind).toBe('named');

    // Another document's history is separate.
    const other = localVersionSource('ws/workspace-01/note/note-0002', {
      state: () => new Uint8Array(),
      indexedDB,
    });
    expect(await other.list()).toEqual([]);
    stop();
  });

  it('refuses an empty name and names past the limit', async () => {
    const source = localVersionSource(NOTE, {
      state: () => new Uint8Array([1]),
      indexedDB: new IDBFactory(),
    });
    await expect(source.create('  ')).rejects.toEqual(new VersionRequestError('invalid'));
    for (let i = 0; i < MAX_NAMED_VERSIONS; i += 1) await source.create(`v${String(i)}`);
    await expect(source.create('one more')).rejects.toMatchObject({ code: 'limit' });
  });

  it('saves automatic versions when due and not for an unchanged document', async () => {
    let now = 5_000_000;
    const doc = textDoc('a');
    const source = localVersionSource(NOTE, {
      state: () => Y.encodeStateAsUpdate(doc),
      indexedDB: new IDBFactory(),
      now: () => now,
    });
    expect(await source.recordAuto(false)).toBe(true);
    doc.getText('t').insert(1, 'b');
    now += 1_000;
    expect(await source.recordAuto(false)).toBe(false);
    expect(await source.recordAuto(true)).toBe(true);
    expect(await source.recordAuto(true)).toBe(false);
    doc.getText('t').insert(2, 'c');
    now += AUTO_VERSION_INTERVAL_MS;
    expect(await source.recordAuto(false)).toBe(true);
    // Same hour: retention keeps the newest automatic version only.
    expect((await source.list()).map((v) => v.kind)).toEqual(['auto']);
  });
});

/** A fake channel: replies come from `answer`; `connected` false makes sends fail. */
function channel(answer: (request: { t: string; req: string }) => VersionReply | null) {
  const listeners = new Set<(payload: string) => void>();
  const state = { connected: true };
  const messages: MessageChannel = {
    isSyncing: () => state.connected,
    send: (_name, payload) => {
      if (!state.connected) return false;
      const reply = answer(JSON.parse(payload) as { t: string; req: string });
      if (reply !== null) {
        queueMicrotask(() => {
          for (const listener of listeners) listener(JSON.stringify(reply));
        });
      }
      return true;
    },
    subscribe: (_name, listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  const broadcast = (reply: VersionReply) => {
    for (const listener of listeners) listener(JSON.stringify(reply));
  };
  return { messages, state, broadcast, listeners };
}

describe('server versions (over the doc connection)', () => {
  it('matches replies to requests, decodes states, and surfaces errors', async () => {
    const version = { id: 'version-1', kind: 'named' as const, label: 'v', createdAt: 1 };
    const { messages, listeners, broadcast } = channel((request) => {
      if (request.t === 'versions/list') {
        return { t: 'versions/list', req: request.req, versions: [version] };
      }
      if (request.t === 'versions/get') {
        return {
          t: 'versions/state',
          req: request.req,
          id: 'version-1',
          state: btoa('\u0001\u0002'),
        };
      }
      return { t: 'versions/error', req: request.req, error: 'read-only' };
    });
    const source = serverVersionSource(messages, NOTE);
    expect(await source.list()).toEqual([version]);
    expect(await source.get('version-1')).toEqual(new Uint8Array([1, 2]));
    await expect(source.create('x')).rejects.toMatchObject({ code: 'read-only' });
    expect(listeners.size).toBe(0); // every request cleaned up after itself

    let changed = 0;
    const stop = source.subscribe(() => (changed += 1));
    broadcast({ t: 'versions/changed' });
    broadcast({ t: 'versions/list', req: 'not-ours', versions: [] });
    expect(changed).toBe(1);
    stop();
  });

  it('fails at once when offline, and after a timeout when nobody answers', async () => {
    const offline = channel(() => null);
    offline.state.connected = false;
    await expect(serverVersionSource(offline.messages, NOTE).list()).rejects.toMatchObject({
      code: 'offline',
    });
    const silent = channel(() => null);
    await expect(serverVersionSource(silent.messages, NOTE, 20).list()).rejects.toMatchObject({
      code: 'timeout',
    });
    expect(silent.listeners.size).toBe(0);
  });
});
