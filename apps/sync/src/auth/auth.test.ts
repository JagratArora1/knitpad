import { SignJWT, UnsecuredJWT } from 'jose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { SyncServer } from '../server.ts';
import { TEST_JWT_SECRET } from '../test/secrets.ts';
import { connect, flushed, startServer, tokenFor } from '../test/harness.ts';
import { authorizeConnection, AccessDenied, type AccessRules } from './authorize.ts';
import {
  CONNECT_TOKEN_MAX_AGE_SECONDS,
  issueConnectToken,
  TokenError,
  verifyConnectToken,
} from './connect-token.ts';

const WORKSPACE = 'workspace-01';
const DOC = `ws/${WORKSPACE}/note/note-0001`;
const key = new TextEncoder().encode(TEST_JWT_SECRET);

/** Development rules: grant tokens honoured, nobody is a member of anything. */
const DEV: AccessRules = {
  roleIn: () => Promise.resolve(null),
  shareRole: () => Promise.resolve(null),
  devGrants: true,
};

async function reason(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof TokenError || error instanceof AccessDenied) return error.reason;
    throw error;
  }
  return 'accepted';
}

describe('connect tokens', () => {
  it('round-trips a valid token', async () => {
    const token = await issueConnectToken(
      { sub: 'user-1', name: 'Ada', ws: WORKSPACE, role: 'editor' },
      TEST_JWT_SECRET,
    );
    expect(await verifyConnectToken(token, TEST_JWT_SECRET)).toEqual({
      sub: 'user-1',
      name: 'Ada',
      ws: WORKSPACE,
      role: 'editor',
    });
  });

  it('refuses a missing, expired, forged or unsigned token', async () => {
    const past = new Date(Date.now() - 20 * 60 * 1000);
    const expired = await issueConnectToken(
      { sub: 'u', ws: WORKSPACE, role: 'editor' },
      TEST_JWT_SECRET,
      { ttlSeconds: 60, now: past },
    );
    const forged = await issueConnectToken(
      { sub: 'u', ws: WORKSPACE, role: 'owner' },
      'a-different-secret-that-is-long-enough!!',
    );
    const unsigned = new UnsecuredJWT({ ws: WORKSPACE, role: 'owner' })
      .setSubject('u')
      .setIssuedAt()
      .setExpirationTime('5m')
      .encode();
    expect(await reason(verifyConnectToken(null, TEST_JWT_SECRET))).toBe('missing');
    expect(await reason(verifyConnectToken(expired, TEST_JWT_SECRET))).toBe('expired');
    expect(await reason(verifyConnectToken(forged, TEST_JWT_SECRET))).toBe('invalid');
    expect(await reason(verifyConnectToken(unsigned, TEST_JWT_SECRET))).toBe('invalid');
  });

  it('refuses a token past its exp, and one that lives longer than 15 minutes', async () => {
    const now = Math.floor(Date.now() / 1000);
    const pastExp = await new SignJWT({ ws: WORKSPACE, role: 'editor' })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject('u')
      .setIssuedAt(now - 120)
      .setExpirationTime(now - 60)
      .sign(key);
    const longLived = await new SignJWT({ ws: WORKSPACE, role: 'editor' })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject('u')
      .setIssuedAt(now)
      .setExpirationTime(now + CONNECT_TOKEN_MAX_AGE_SECONDS * 4)
      .sign(key);
    expect(await reason(verifyConnectToken(pastExp, TEST_JWT_SECRET))).toBe('expired');
    expect(await reason(verifyConnectToken(longLived, TEST_JWT_SECRET))).toBe('too-long-lived');
  });

  it('refuses another algorithm, a token without exp, and bad claims', async () => {
    const hs512 = await new SignJWT({ ws: WORKSPACE, role: 'editor' })
      .setProtectedHeader({ alg: 'HS512' })
      .setSubject('u')
      .setIssuedAt()
      .setExpirationTime('5m')
      .sign(new TextEncoder().encode(TEST_JWT_SECRET.repeat(2)));
    const noExp = await new SignJWT({ ws: WORKSPACE, role: 'editor' })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject('u')
      .setIssuedAt()
      .sign(key);
    const badRole = await new SignJWT({ ws: WORKSPACE, role: 'admin' })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject('u')
      .setIssuedAt()
      .setExpirationTime('5m')
      .sign(key);
    expect(await reason(verifyConnectToken(hs512, TEST_JWT_SECRET))).toBe('invalid');
    expect(await reason(verifyConnectToken(noExp, TEST_JWT_SECRET))).toBe('invalid');
    expect(await reason(verifyConnectToken(badRole, TEST_JWT_SECRET))).toBe('bad-claims');
  });

  it('will not issue a token that lives longer than 15 minutes', async () => {
    await expect(
      issueConnectToken({ sub: 'u', ws: WORKSPACE, role: 'editor' }, TEST_JWT_SECRET, {
        ttlSeconds: CONNECT_TOKEN_MAX_AGE_SECONDS + 1,
      }),
    ).rejects.toThrow('ttlSeconds');
  });
});

describe('authorizeConnection', () => {
  it('lets a grant token into its own workspace, read-only for viewers', async () => {
    const editor = await authorizeConnection(
      { token: await tokenFor(WORKSPACE, 'editor'), documentName: DOC },
      TEST_JWT_SECRET,
      DEV,
    );
    expect(editor).toMatchObject({ userId: 'user-1', role: 'editor', readOnly: false });
    const viewer = await authorizeConnection(
      { token: await tokenFor(WORKSPACE, 'viewer'), documentName: DOC },
      TEST_JWT_SECRET,
      DEV,
    );
    expect(viewer.readOnly).toBe(true);
  });

  it('refuses a malformed document name and another workspace', async () => {
    const token = await tokenFor(WORKSPACE, 'owner');
    expect(
      await reason(
        authorizeConnection({ token, documentName: '../etc/passwd' }, TEST_JWT_SECRET, DEV),
      ),
    ).toBe('bad-document-name');
    expect(
      await reason(
        authorizeConnection(
          { token, documentName: 'ws/other-workspace/note/note-0001' },
          TEST_JWT_SECRET,
          DEV,
        ),
      ),
    ).toBe('no-access');
  });

  it('refuses grant tokens unless development grants are on (production)', async () => {
    const token = await tokenFor(WORKSPACE, 'owner');
    const production: AccessRules = { ...DEV, devGrants: false };
    expect(
      await reason(authorizeConnection({ token, documentName: DOC }, TEST_JWT_SECRET, production)),
    ).toBe('no-access');
  });

  it("gives an account token the user's role from the workspace's memberships", async () => {
    const roles: Record<string, 'owner' | 'viewer'> = {
      [`${WORKSPACE}/ada`]: 'owner',
      [`${WORKSPACE}/bo`]: 'viewer',
    };
    const members: AccessRules = {
      roleIn: (workspaceId, userId) => Promise.resolve(roles[`${workspaceId}/${userId}`] ?? null),
      shareRole: () => Promise.resolve(null),
      devGrants: false,
    };
    const tokenOf = (sub: string) => issueConnectToken({ sub, name: sub }, TEST_JWT_SECRET);
    const ada = await authorizeConnection(
      { token: await tokenOf('ada'), documentName: DOC },
      TEST_JWT_SECRET,
      members,
    );
    expect(ada).toEqual({
      userId: 'ada',
      name: 'ada',
      workspaceId: WORKSPACE,
      role: 'owner',
      readOnly: false,
      shareId: null,
    });
    const bo = await authorizeConnection(
      { token: await tokenOf('bo'), documentName: DOC },
      TEST_JWT_SECRET,
      members,
    );
    expect(bo).toMatchObject({ role: 'viewer', readOnly: true });
    // Not a member: refused, whatever the token says about itself.
    expect(
      await reason(
        authorizeConnection(
          { token: await tokenOf('cy'), documentName: DOC },
          TEST_JWT_SECRET,
          members,
        ),
      ),
    ).toBe('no-access');
  });

  it('gives a share-link grant the role its link grants now, never its own claim', async () => {
    const live: Record<string, 'viewer' | 'editor'> = { 'share-view-1': 'viewer' };
    const shares: AccessRules = {
      roleIn: () => Promise.resolve(null),
      shareRole: (shareId, workspaceId) =>
        Promise.resolve(workspaceId === WORKSPACE ? (live[shareId] ?? null) : null),
      devGrants: false,
    };
    // The token claims editor, but the link grants view: the link decides.
    const grant = (sid: string, ws = WORKSPACE) =>
      issueConnectToken({ sub: 'guest-1', ws, role: 'editor', sid }, TEST_JWT_SECRET);
    const viewer = await authorizeConnection(
      { token: await grant('share-view-1'), documentName: DOC },
      TEST_JWT_SECRET,
      shares,
    );
    expect(viewer).toMatchObject({ role: 'viewer', readOnly: true, shareId: 'share-view-1' });
    // Revoked or expired (no longer live), or another workspace's document: refused.
    expect(
      await reason(
        authorizeConnection(
          { token: await grant('share-gone-1'), documentName: DOC },
          TEST_JWT_SECRET,
          shares,
        ),
      ),
    ).toBe('no-access');
    expect(
      await reason(
        authorizeConnection(
          { token: await grant('share-view-1'), documentName: 'ws/other-workspace/note/note-0001' },
          TEST_JWT_SECRET,
          shares,
        ),
      ),
    ).toBe('no-access');
  });

  it('refuses a share id without a workspace grant', async () => {
    const now = Math.floor(Date.now() / 1000);
    const token = await new SignJWT({ sid: 'share-view-1' })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject('u')
      .setIssuedAt(now)
      .setExpirationTime(now + 60)
      .sign(key);
    expect(await reason(verifyConnectToken(token, TEST_JWT_SECRET))).toBe('bad-claims');
  });

  it('refuses a token with a workspace but no role, or a role but no workspace', async () => {
    const now = Math.floor(Date.now() / 1000);
    for (const claims of [{ ws: WORKSPACE }, { role: 'owner' }]) {
      const token = await new SignJWT(claims)
        .setProtectedHeader({ alg: 'HS256' })
        .setSubject('u')
        .setIssuedAt(now)
        .setExpirationTime(now + 60)
        .sign(key);
      expect(await reason(verifyConnectToken(token, TEST_JWT_SECRET))).toBe('bad-claims');
    }
  });
});

describe('sync server authentication', () => {
  let server: SyncServer;
  let url: string;

  beforeAll(async () => {
    ({ server, url } = await startServer());
  });
  afterAll(async () => {
    await server.stop();
  });

  it('refuses a connection without a token or with a forged one', async () => {
    await expect(connect(url, DOC, null)).rejects.toThrow('authentication failed');
    const forged = await issueConnectToken(
      { sub: 'u', ws: WORKSPACE, role: 'owner' },
      'a-different-secret-that-is-long-enough!!',
    );
    await expect(connect(url, DOC, forged)).rejects.toThrow('authentication failed');
  });

  it('refuses a token for another workspace', async () => {
    const token = await tokenFor('other-workspace', 'owner');
    await expect(connect(url, DOC, token)).rejects.toThrow('authentication failed');
  });

  it(
    "drops a viewer's edits on the server, while an editor's go through",
    { timeout: 15_000 },
    async () => {
      const name = `ws/${WORKSPACE}/note/note-read-only`;
      const editor = await connect(url, name, await tokenFor(WORKSPACE, 'editor', 'editor-1'));
      const viewer = await connect(url, name, await tokenFor(WORKSPACE, 'viewer', 'viewer-1'));

      editor.doc.getText('content').insert(0, 'from the editor');
      await flushed(editor);
      await expect.poll(() => viewer.doc.getText('content').toJSON()).toBe('from the editor');

      // The viewer changes its own copy; the server must not apply or forward it.
      viewer.doc.getText('content').insert(0, 'viewer edit: ');
      await new Promise((resolve) => setTimeout(resolve, 400));
      expect(editor.doc.getText('content').toJSON()).toBe('from the editor');

      // A fresh client sees only the editor's text.
      const fresh = await connect(url, name, await tokenFor(WORKSPACE, 'editor', 'editor-2'));
      expect(fresh.doc.getText('content').toJSON()).toBe('from the editor');
      for (const client of [editor, viewer, fresh]) client.provider.destroy();
    },
  );
});
