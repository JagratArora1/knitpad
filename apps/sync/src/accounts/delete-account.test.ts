import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HocuspocusProvider } from '@hocuspocus/provider';
import { ACCESS_ENDED_REASON } from '@knitpad/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import type { SyncServer } from '../server.ts';
import type { DocumentStore } from '../store/document-store.ts';
import { createSqliteStore } from '../store/sqlite-store.ts';
import { connect, flushed, startServer } from '../test/harness.ts';

// Account deletion (M8, D63) through the real route and a real sync server: the account, the
// workspaces it owns and their documents and versions go; everyone else's stay.

const APP = 'http://localhost:5173';
const PASSWORD = 'correct horse battery';
const OWNED = 'owned-ws-0001';
const KEPT = 'kept-ws-00001';
const NOTE = `ws/${OWNED}/note/note-0001`;
const KEPT_NOTE = `ws/${KEPT}/note/note-0001`;

const dir = mkdtempSync(join(tmpdir(), 'knitpad-delete-'));
const path = join(dir, 'knitpad.sqlite');
let server: SyncServer;
let base: string;
let wsUrl: string;
/** A second handle on the server's database file, to see what the server stored. */
let reader: DocumentStore;

beforeAll(async () => {
  ({
    server,
    httpUrl: base,
    url: wsUrl,
  } = await startServer(
    path,
    { DEV_AUTH: 'false', ALLOWED_ORIGINS: APP, APP_URL: APP },
    {
      google: null,
    },
  ));
  reader = createSqliteStore(path);
});
afterAll(async () => {
  await server.stop();
  await reader.close();
  rmSync(dir, { recursive: true, force: true });
});

function post(route: string, body: unknown, cookie?: string) {
  return fetch(`${base}${route}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin: APP,
      ...(cookie === undefined ? {} : { cookie }),
    },
    body: JSON.stringify(body),
  });
}

async function account(email: string): Promise<string> {
  expect((await post('/auth/sign-up', { email, password: PASSWORD, name: email })).status).toBe(
    202,
  );
  await server.accounts.idle();
  const outbox = (await (await fetch(`${base}/dev/outbox`)).json()) as {
    messages: { to: string; text: string }[];
  };
  const mail = outbox.messages.filter((m) => m.to === email).at(-1);
  const token = /\?token=([A-Za-z0-9_-]{43})/.exec(mail?.text ?? '')?.[1];
  const verified = await post('/auth/verify-email', { token });
  const cookie = verified.headers.getSetCookie()[0]?.split(';')[0];
  if (cookie === undefined) throw new Error('no session cookie');
  return cookie;
}

async function accountToken(cookie: string): Promise<string> {
  const response = await post('/auth/token', {}, cookie);
  expect(response.status).toBe(200);
  return ((await response.json()) as { token: string }).token;
}

/** Writes `text` into a document and disconnects, once the server has stored it. */
async function write(name: string, token: string, text: string): Promise<void> {
  const client = await connect(wsUrl, name, token);
  client.doc.getText('t').insert(0, text);
  await flushed(client);
  client.provider.destroy();
  await expect.poll(() => reader.fetch(name), { timeout: 10_000 }).not.toBeNull();
}

describe('deleting an account', () => {
  it(
    "deletes the account, its workspaces' documents and versions, and ends their connections",
    { timeout: 40_000 },
    async () => {
      const owner = await account('owner@example.test');
      const friend = await account('friend@example.test');
      expect((await post('/workspaces', { id: OWNED }, owner)).status).toBe(201);
      expect((await post('/workspaces', { id: KEPT }, friend)).status).toBe(201);
      await write(NOTE, await accountToken(owner), 'owner notes');
      await write(KEPT_NOTE, await accountToken(friend), 'friend notes');
      await expect.poll(() => reader.listVersions(NOTE)).not.toEqual([]);

      // A guest on a link to the owner's workspace, connected when the account goes.
      const link = await post(
        `/workspaces/${OWNED}/shares`,
        { permission: 'edit', expiresInDays: null },
        owner,
      );
      const linkToken = new URL(((await link.json()) as { url: string }).url).pathname
        .split('/')
        .at(-1);
      const grant = await post('/shares/redeem', { token: linkToken });
      const guestToken = ((await grant.json()) as { token: string }).token;
      let closedWith: (reason: string) => void = () => undefined;
      const closed = new Promise<string>((resolve) => (closedWith = resolve));
      let synced: () => void = () => undefined;
      const ready = new Promise<void>((resolve) => (synced = resolve));
      const guest = new HocuspocusProvider({
        url: wsUrl,
        name: NOTE,
        document: new Y.Doc(),
        token: guestToken,
        onSynced: () => synced(),
        onClose: ({ event }) => closedWith(event.reason),
      });
      await ready;

      // Signed in, and the address typed again: anything less is refused and deletes nothing.
      expect(
        (await post('/auth/delete-account', { confirmEmail: 'owner@example.test' })).status,
      ).toBe(401);
      const mismatch = await post(
        '/auth/delete-account',
        { confirmEmail: 'friend@example.test' },
        owner,
      );
      expect(mismatch.status).toBe(400);
      expect(await mismatch.json()).toEqual({ error: 'email_mismatch' });

      const deleted = await post(
        '/auth/delete-account',
        { confirmEmail: ' Owner@Example.test ' },
        owner,
      );
      expect(deleted.status).toBe(204);
      expect(deleted.headers.getSetCookie()[0]).toMatch(/Max-Age=0/);

      // The guest's connection closed, saying why; its link no longer opens.
      expect(await closed).toBe(ACCESS_ENDED_REASON);
      guest.destroy();
      expect((await post('/shares/redeem', { token: linkToken })).status).toBe(400);
      await expect(connect(wsUrl, NOTE, guestToken)).rejects.toThrow('authentication failed');

      // The session is over and the password no longer signs in.
      expect((await post('/auth/token', {}, owner)).status).toBe(401);
      const signIn = await post('/auth/sign-in', {
        email: 'owner@example.test',
        password: PASSWORD,
      });
      expect(signIn.status).toBe(401);

      // The owned workspace's document and versions are gone; the friend's are untouched.
      expect(await reader.fetch(NOTE)).toBeNull();
      expect(await reader.listVersions(NOTE)).toEqual([]);
      expect(await reader.fetch(KEPT_NOTE)).not.toBeNull();
      await write(KEPT_NOTE, await accountToken(friend), 'still syncing ');

      // The address and the workspace id are free again, and the workspace stores normally.
      const again = await account('owner@example.test');
      expect((await post('/workspaces', { id: OWNED }, again)).status).toBe(201);
      await write(NOTE, await accountToken(again), 'a fresh start');
      const reloaded = await connect(wsUrl, NOTE, await accountToken(again));
      expect(reloaded.doc.getText('t').toJSON()).toBe('a fresh start');
      reloaded.provider.destroy();
    },
  );
});
