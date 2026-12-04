import { HocuspocusProvider } from '@hocuspocus/provider';
import { SHARE_REVOKED_REASON } from '@knitpad/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import type { SyncServer } from '../server.ts';
import { connect, flushed, startServer } from '../test/harness.ts';

// M4 share links (D50) through the real routes and a real sync server.

const APP = 'http://localhost:5173';
const PASSWORD = 'correct horse battery';
const WORKSPACE = 'shared-ws-0001';
const NOTE = `ws/${WORKSPACE}/note/note-0001`;
const DAY = 24 * 60 * 60 * 1000;

let server: SyncServer;
let base: string;
let wsUrl: string;
/** The server's clock: real time, unless a test moves it (and puts it back). */
let offset = 0;

beforeAll(async () => {
  ({
    server,
    httpUrl: base,
    url: wsUrl,
  } = await startServer(
    ':memory:',
    { DEV_AUTH: 'false', ALLOWED_ORIGINS: APP, APP_URL: APP },
    { google: null, now: () => Date.now() + offset },
  ));
});
afterAll(async () => {
  await server.stop();
});

function post(path: string, body: unknown, cookie?: string) {
  return fetch(`${base}${path}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin: APP,
      ...(cookie === undefined ? {} : { cookie }),
    },
    body: JSON.stringify(body),
  });
}

function get(path: string, cookie?: string) {
  return fetch(`${base}${path}`, {
    headers: { origin: APP, ...(cookie === undefined ? {} : { cookie }) },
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
  return ((await (await post('/auth/token', {}, cookie)).json()) as { token: string }).token;
}

async function createLink(
  cookie: string,
  permission: 'view' | 'edit',
  expiresInDays: number | null = null,
) {
  const response = await post(
    `/workspaces/${WORKSPACE}/shares`,
    { permission, expiresInDays },
    cookie,
  );
  expect(response.status).toBe(201);
  const body = (await response.json()) as { link: { id: string }; url: string };
  const token = new URL(body.url).pathname.split('/').at(-1) ?? '';
  return { id: body.link.id, url: body.url, token };
}

async function redeem(token: string, cookie?: string) {
  return post('/shares/redeem', { token }, cookie);
}

async function grantToken(token: string): Promise<string> {
  const response = await redeem(token);
  expect(response.status).toBe(200);
  return ((await response.json()) as { token: string }).token;
}

let owner: string;

describe('share links', () => {
  beforeAll(async () => {
    owner = await account('owner@example.test');
    expect((await post('/workspaces', { id: WORKSPACE }, owner)).status).toBe(201);
  });

  it('are created and listed by members who may share, never by others', async () => {
    const stranger = await account('stranger@example.test');
    const view = await createLink(owner, 'view');
    expect(view.url).toMatch(new RegExp(`^${APP}/s/[A-Za-z0-9_-]{43}$`));
    const list = (await (await get(`/workspaces/${WORKSPACE}/shares`, owner)).json()) as {
      links: { id: string; permission: string; expiresAt: number | null }[];
    };
    expect(list.links).toContainEqual(
      expect.objectContaining({ id: view.id, permission: 'view', expiresAt: null }),
    );
    // The list never shows tokens.
    expect(JSON.stringify(list)).not.toContain(view.token);

    expect((await get(`/workspaces/${WORKSPACE}/shares`, stranger)).status).toBe(403);
    const refused = await post(
      `/workspaces/${WORKSPACE}/shares`,
      { permission: 'edit', expiresInDays: null },
      stranger,
    );
    expect(refused.status).toBe(403);
    expect(
      (await post(`/workspaces/${WORKSPACE}/shares`, { permission: 'view', expiresInDays: null }))
        .status,
    ).toBe(401);
    // Only 1, 7 or 30 days, and view or edit (never owner).
    for (const bad of [
      { permission: 'view', expiresInDays: 3 },
      { permission: 'owner', expiresInDays: null },
    ]) {
      expect((await post(`/workspaces/${WORKSPACE}/shares`, bad, owner)).status).toBe(400);
    }
    expect((await get('/workspaces/bad%20id/shares', owner)).status).toBe(404);
  });

  it(
    'let a view-link guest read live, but drop what the guest writes',
    { timeout: 15_000 },
    async () => {
      const view = await createLink(owner, 'view');
      const response = await redeem(view.token);
      expect(await response.clone().json()).toMatchObject({
        workspaceId: WORKSPACE,
        role: 'viewer',
      });

      const writer = await connect(wsUrl, NOTE, await accountToken(owner));
      writer.doc.getText('t').insert(0, 'from the owner');
      await flushed(writer);
      const guest = await connect(
        wsUrl,
        NOTE,
        ((await response.json()) as { token: string }).token,
      );
      expect(guest.doc.getText('t').toJSON()).toBe('from the owner');

      guest.doc.getText('t').insert(0, 'guest edit: ');
      await new Promise((resolve) => setTimeout(resolve, 400));
      expect(writer.doc.getText('t').toJSON()).toBe('from the owner');
      for (const client of [writer, guest]) client.provider.destroy();
    },
  );

  it('let an edit-link guest edit live', { timeout: 15_000 }, async () => {
    const edit = await createLink(owner, 'edit');
    const name = `ws/${WORKSPACE}/note/note-0002`;
    const writer = await connect(wsUrl, name, await accountToken(owner));
    const guest = await connect(wsUrl, name, await grantToken(edit.token));
    guest.doc.getText('t').insert(0, 'from the guest');
    await expect.poll(() => writer.doc.getText('t').toJSON()).toBe('from the guest');
    for (const client of [writer, guest]) client.provider.destroy();
  });

  it(
    'stop working the moment they are revoked, even for a connected guest',
    { timeout: 20_000 },
    async () => {
      const edit = await createLink(owner, 'edit');
      const token = await grantToken(edit.token);
      const name = `ws/${WORKSPACE}/note/note-0003`;
      const member = await connect(wsUrl, name, await accountToken(owner));
      const doc = new Y.Doc();
      let closedWith: (reason: string) => void = () => undefined;
      const closed = new Promise<string>((resolve) => (closedWith = resolve));
      let synced: () => void = () => undefined;
      const ready = new Promise<void>((resolve) => (synced = resolve));
      const guest = new HocuspocusProvider({
        url: wsUrl,
        name,
        document: doc,
        token,
        onSynced: () => synced(),
        onClose: ({ event }) => closedWith(event.reason),
      });
      await ready;

      const revoked = await post(`/workspaces/${WORKSPACE}/shares/${edit.id}/revoke`, {}, owner);
      expect(revoked.status).toBe(204);
      // The server closed the guest's connection to the document, saying why.
      expect(await closed).toBe(SHARE_REVOKED_REASON);
      // Nothing the guest writes now reaches anyone; the member still syncs.
      doc.getText('t').insert(0, 'after revoke');
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(member.doc.getText('t').toJSON()).toBe('');
      guest.destroy();
      const other = await connect(wsUrl, name, await accountToken(owner));
      other.doc.getText('t').insert(0, 'members carry on');
      await expect.poll(() => member.doc.getText('t').toJSON()).toBe('members carry on');

      // Connecting again with the old grant is refused, and the link can't be opened again.
      await expect(connect(wsUrl, name, token)).rejects.toThrow('authentication failed');
      expect((await redeem(edit.token)).status).toBe(400);
      expect(
        (await post(`/workspaces/${WORKSPACE}/shares/${edit.id}/revoke`, {}, owner)).status,
      ).toBe(404);
      const list = (await (await get(`/workspaces/${WORKSPACE}/shares`, owner)).json()) as {
        links: { id: string }[];
      };
      expect(list.links.map((link) => link.id)).not.toContain(edit.id);
      for (const client of [member, other]) client.provider.destroy();
    },
  );

  it('stop working when they expire', async () => {
    const day = await createLink(owner, 'view', 1);
    expect((await redeem(day.token)).status).toBe(200);
    offset = DAY + 1000;
    try {
      const late = await redeem(day.token);
      expect(late.status).toBe(400);
      expect(await late.json()).toEqual({ error: 'invalid_link' });
    } finally {
      offset = 0;
    }
  });

  it('name a signed-in guest in the grant, and an anonymous one as a guest', async () => {
    const view = await createLink(owner, 'view');
    const reader = await account('reader@example.test');
    const claims = (token: string) =>
      JSON.parse(Buffer.from(token.split('.')[1] ?? '', 'base64url').toString()) as {
        sub: string;
        name?: string;
        sid: string;
      };
    const signedIn = claims(
      ((await (await redeem(view.token, reader)).json()) as { token: string }).token,
    );
    expect(signedIn).toMatchObject({ name: 'reader@example.test', sid: view.id });
    expect(signedIn.sub).not.toMatch(/^guest-/);
    const anonymous = claims(await grantToken(view.token));
    expect(anonymous.sub).toMatch(/^guest-/);
    expect(anonymous.name).toBeUndefined();
  });
});
