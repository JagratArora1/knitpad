import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { SyncServer } from '../server.ts';
import { connect, startServer, tokenFor } from '../test/harness.ts';
import { GoogleSignInError, type GoogleClient, type GoogleProfile } from './google.ts';

const APP = 'http://localhost:5173';
const PASSWORD = 'correct horse battery';

/** Google, faked: one good code; it records the nonce it was asked to check. */
function fakeGoogle(profile: GoogleProfile): GoogleClient & { nonces: string[] } {
  const nonces: string[] = [];
  return {
    nonces,
    authorizationUrl: ({ state, nonce, codeChallenge }) =>
      `https://google.test/auth?state=${state}&nonce=${nonce}&challenge=${codeChallenge}`,
    profileFromCode: ({ code, nonce }) => {
      nonces.push(nonce);
      return code === 'good-code'
        ? Promise.resolve(profile)
        : Promise.reject(new GoogleSignInError('token-exchange'));
    },
  };
}

let server: SyncServer;
let base: string;
let wsUrl: string;
const google = fakeGoogle({ subject: 'g-1', email: 'gail@example.test', name: 'Gail' });

beforeAll(async () => {
  const started = await startServer(
    ':memory:',
    { DEV_AUTH: 'false', ALLOWED_ORIGINS: APP, APP_URL: APP },
    { google },
  );
  ({ server, httpUrl: base, url: wsUrl } = started);
});
afterAll(async () => {
  await server.stop();
});

function post(path: string, body: unknown, options: { cookie?: string; origin?: string } = {}) {
  return fetch(`${base}${path}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(options.origin === '' ? {} : { origin: options.origin ?? APP }),
      ...(options.cookie === undefined ? {} : { cookie: options.cookie }),
    },
    body: JSON.stringify(body),
  });
}

function get(path: string, cookie?: string) {
  return fetch(`${base}${path}`, {
    headers: { origin: APP, ...(cookie === undefined ? {} : { cookie }) },
    redirect: 'manual',
  });
}

/** `name=value` of the cookie called `name` that a response sets. */
function cookieFrom(response: Response, name: string): string {
  const header = response.headers.getSetCookie().find((c) => c.startsWith(`${name}=`));
  if (header === undefined) throw new Error(`no ${name} cookie`);
  return header.split(';')[0] ?? '';
}

async function lastLinkToken(): Promise<string> {
  await server.accounts.idle();
  const outbox = (await (await fetch(`${base}/dev/outbox`)).json()) as {
    messages: { text: string }[];
  };
  const match = /\?token=([A-Za-z0-9_-]{43})/.exec(outbox.messages.at(-1)?.text ?? '');
  if (match?.[1] === undefined) throw new Error('no link in the outbox');
  return match[1];
}

/** Signs up `email` through the routes; returns the session cookie. */
async function account(email: string): Promise<string> {
  expect((await post('/auth/sign-up', { email, password: PASSWORD, name: 'Ada' })).status).toBe(
    202,
  );
  const verified = await post('/auth/verify-email', { token: await lastLinkToken() });
  expect(verified.status).toBe(200);
  return cookieFrom(verified, 'kp_session');
}

describe('account routes', () => {
  it('signs up, confirms by link, and keeps the session in an HttpOnly cookie', async () => {
    const signUp = await post('/auth/sign-up', {
      email: ' Ada@Example.TEST ',
      password: PASSWORD,
      name: 'Ada',
    });
    expect(signUp.status).toBe(202);
    expect(await signUp.json()).toEqual({ status: 'check_email' });
    expect(signUp.headers.get('access-control-allow-origin')).toBe(APP);
    expect(signUp.headers.get('access-control-allow-credentials')).toBe('true');

    const verified = await post('/auth/verify-email', { token: await lastLinkToken() });
    expect(verified.status).toBe(200);
    const { user } = (await verified.json()) as { user: { id: string } };
    expect(user).toMatchObject({ email: 'ada@example.test', name: 'Ada' });
    const setCookie = verified.headers.getSetCookie()[0] ?? '';
    expect(setCookie).toMatch(
      /^kp_session=[A-Za-z0-9_-]{43}; Path=\/; Max-Age=2592000; HttpOnly; SameSite=Lax$/,
    );
    const cookie = cookieFrom(verified, 'kp_session');

    const session = await get('/auth/session', cookie);
    expect(await session.json()).toEqual({
      user: { id: user.id, email: 'ada@example.test', name: 'Ada' },
      workspaces: [],
      providers: { google: true },
    });

    const signOut = await post('/auth/sign-out', {}, { cookie });
    expect(signOut.status).toBe(204);
    expect(signOut.headers.getSetCookie()[0]).toMatch(/^kp_session=; Path=\/; Max-Age=0;/);
    const after = await get('/auth/session', cookie);
    expect(((await after.json()) as { user: unknown }).user).toBeNull();
    // The browser still had the dead cookie: the server asks it to drop it.
    expect(after.headers.getSetCookie()[0]).toMatch(/^kp_session=; /);
  });

  it('signs in with the password, and refuses a wrong one without saying which part was wrong', async () => {
    await account('bo@example.test');
    const ok = await post('/auth/sign-in', { email: 'BO@example.test', password: PASSWORD });
    expect(ok.status).toBe(200);
    expect(cookieFrom(ok, 'kp_session')).toMatch(/^kp_session=/);
    for (const attempt of [
      { email: 'bo@example.test', password: 'wrong password!!' },
      { email: 'nobody@example.test', password: PASSWORD },
    ]) {
      const refused = await post('/auth/sign-in', attempt);
      expect(refused.status).toBe(401);
      expect(await refused.json()).toEqual({ error: 'invalid_credentials' });
    }
  });

  it('refuses posts from other sites, without JSON, too large, or malformed', async () => {
    const body = { email: 'x@example.test', password: PASSWORD };
    expect((await post('/auth/sign-in', body, { origin: 'https://evil.example' })).status).toBe(
      403,
    );
    expect((await post('/auth/sign-in', body, { origin: '' })).status).toBe(403);
    const form = await fetch(`${base}/auth/sign-in`, {
      method: 'POST',
      headers: { origin: APP, 'content-type': 'application/x-www-form-urlencoded' },
      body: 'email=x&password=y',
    });
    expect(form.status).toBe(415);
    const huge = await post('/auth/sign-up', { email: 'x@example.test', pad: 'x'.repeat(20_000) });
    expect(huge.status).toBe(413);
    const short = await post('/auth/sign-up', {
      email: 'x@example.test',
      password: 'short',
      name: 'X',
    });
    expect(short.status).toBe(400);
    expect(await short.json()).toEqual({ error: 'invalid_request' });
    expect((await get('/auth/sign-in')).status).toBe(405);
    expect((await get('/auth/nothing-here')).status).toBe(404);
  });

  it('answers CORS preflight for the web app only', async () => {
    const preflight = (origin: string) =>
      fetch(`${base}/auth/token`, { method: 'OPTIONS', headers: { origin } });
    const allowed = await preflight(APP);
    expect(allowed.status).toBe(204);
    expect(allowed.headers.get('access-control-allow-origin')).toBe(APP);
    expect(allowed.headers.get('access-control-allow-credentials')).toBe('true');
    const other = await preflight('https://evil.example');
    expect(other.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('limits sign-in attempts per address', { timeout: 20_000 }, async () => {
    const attempt = () =>
      post('/auth/sign-in', { email: 'target@example.test', password: 'guess number n' });
    for (let i = 0; i < 10; i += 1) expect((await attempt()).status).toBe(401);
    const limited = await attempt();
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get('retry-after'))).toBeGreaterThan(0);
  });

  it('resets a password by link, which signs out other sessions', async () => {
    const old = await account('cy@example.test');
    expect((await post('/auth/password-reset/request', { email: 'cy@example.test' })).status).toBe(
      202,
    );
    // An unknown address gets the same answer.
    expect(
      (await post('/auth/password-reset/request', { email: 'nobody@example.test' })).status,
    ).toBe(202);
    const token = await lastLinkToken();
    const reset = await post('/auth/password-reset/confirm', {
      token,
      password: 'a brand new password',
    });
    expect(reset.status).toBe(200);
    expect(cookieFrom(reset, 'kp_session')).toMatch(/^kp_session=/);
    expect(((await (await get('/auth/session', old)).json()) as { user: unknown }).user).toBeNull();
    const again = await post('/auth/password-reset/confirm', { token, password: 'whatever else!' });
    expect(again.status).toBe(400);
    expect(await again.json()).toEqual({ error: 'invalid_link' });
  });
});

describe('workspaces and connect tokens', () => {
  it(
    'gives members, and only members, access to a published workspace',
    { timeout: 15_000 },
    async () => {
      const owner = await account('owner@example.test');
      const other = await account('other@example.test');
      const workspaceId = 'published-ws-1';
      const doc = `ws/${workspaceId}/note/note-0001`;

      expect((await post('/auth/token', {})).status).toBe(401);
      const tokenResponse = await post('/auth/token', {}, { cookie: owner });
      expect(tokenResponse.status).toBe(200);
      const { token, expiresAt } = (await tokenResponse.json()) as {
        token: string;
        expiresAt: number;
      };
      expect(expiresAt - Date.now()).toBeGreaterThan(14 * 60 * 1000);
      expect(expiresAt - Date.now()).toBeLessThanOrEqual(15 * 60 * 1000);

      // Not published yet: nobody is a member.
      await expect(connect(wsUrl, doc, token)).rejects.toThrow('authentication failed');

      const published = await post('/workspaces', { id: workspaceId }, { cookie: owner });
      expect(published.status).toBe(201);
      expect(await published.json()).toEqual({ id: workspaceId, role: 'owner' });
      expect((await post('/workspaces', { id: workspaceId }, { cookie: owner })).status).toBe(200);
      const taken = await post('/workspaces', { id: workspaceId }, { cookie: other });
      expect(taken.status).toBe(409);
      expect(await taken.json()).toEqual({ error: 'workspace_taken' });
      expect((await post('/workspaces', { id: '../x' }, { cookie: owner })).status).toBe(400);
      expect((await post('/workspaces', { id: workspaceId })).status).toBe(401);

      const session = (await (await get('/auth/session', owner)).json()) as { workspaces: unknown };
      expect(session.workspaces).toEqual([{ id: workspaceId, role: 'owner' }]);

      const client = await connect(wsUrl, doc, token);
      client.provider.destroy();

      const otherToken = (await (await post('/auth/token', {}, { cookie: other })).json()) as {
        token: string;
      };
      await expect(connect(wsUrl, doc, otherToken.token)).rejects.toThrow('authentication failed');
      // Without DEV_AUTH, a grant token that names the workspace is no way in either.
      await expect(connect(wsUrl, doc, await tokenFor(workspaceId, 'owner'))).rejects.toThrow(
        'authentication failed',
      );
    },
  );
});

describe('Google sign-in routes', () => {
  async function start(next: string) {
    const response = await get(`/auth/google/start?next=${encodeURIComponent(next)}`);
    expect(response.status).toBe(302);
    const location = new URL(response.headers.get('location') ?? '');
    return {
      cookie: cookieFrom(response, 'kp_google'),
      setCookie: response.headers.getSetCookie()[0] ?? '',
      state: location.searchParams.get('state') ?? '',
      nonce: location.searchParams.get('nonce') ?? '',
      challenge: location.searchParams.get('challenge') ?? '',
    };
  }

  it('sends the browser to Google and back, signed in, to the page it started on', async () => {
    const flow = await start('/w/abc12345');
    expect(flow.setCookie).toMatch(
      /^kp_google=[\w.-]+; Path=\/; Max-Age=600; HttpOnly; SameSite=Lax$/,
    );
    expect(flow.state).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(flow.challenge).toMatch(/^[A-Za-z0-9_-]{43}$/);

    const callback = await get(
      `/auth/google/callback?code=good-code&state=${flow.state}`,
      flow.cookie,
    );
    expect(callback.status).toBe(302);
    expect(callback.headers.get('location')).toBe(`${APP}/w/abc12345`);
    expect(google.nonces.at(-1)).toBe(flow.nonce);
    const session = cookieFrom(callback, 'kp_session');
    expect(cookieFrom(callback, 'kp_google')).toBe('kp_google=');
    const me = (await (await get('/auth/session', session)).json()) as { user: unknown };
    expect(me.user).toMatchObject({ email: 'gail@example.test', name: 'Gail' });
  });

  it('refuses a callback whose state does not match the browser, or that has no state cookie', async () => {
    const flow = await start('/');
    const signInError = `${APP}/sign-in?error=google`;
    const forged = await get('/auth/google/callback?code=good-code&state=forged', flow.cookie);
    expect(forged.headers.get('location')).toBe(signInError);
    const noCookie = await get(`/auth/google/callback?code=good-code&state=${flow.state}`);
    expect(noCookie.headers.get('location')).toBe(signInError);
    const badCode = await get(`/auth/google/callback?code=bad&state=${flow.state}`, flow.cookie);
    expect(badCode.headers.get('location')).toBe(signInError);
    for (const response of [forged, noCookie, badCode]) {
      expect(response.headers.getSetCookie().some((c) => c.startsWith('kp_session='))).toBe(false);
    }
  });

  it('never redirects to another site after sign-in', async () => {
    const flow = await start('//evil.example/phish');
    const callback = await get(
      `/auth/google/callback?code=good-code&state=${flow.state}`,
      flow.cookie,
    );
    expect(callback.headers.get('location')).toBe(`${APP}/`);
  });
});

describe('without Google, and over https', () => {
  it('turns Google off, and uses Secure __Host- cookies behind https', async () => {
    const https = await startServer(
      ':memory:',
      { DEV_AUTH: 'false', ALLOWED_ORIGINS: APP, SYNC_PUBLIC_URL: 'https://sync.example.test' },
      { google: null },
    );
    try {
      const session = await fetch(`${https.httpUrl}/auth/session`);
      expect(((await session.json()) as { providers: unknown }).providers).toEqual({
        google: false,
      });
      expect((await fetch(`${https.httpUrl}/auth/google/start`)).status).toBe(404);
      const signIn = await fetch(`${https.httpUrl}/auth/sign-up`, {
        method: 'POST',
        headers: { origin: APP, 'content-type': 'application/json' },
        body: JSON.stringify({ email: 'h@example.test', password: PASSWORD, name: 'H' }),
      });
      expect(signIn.status).toBe(202);
      await https.server.accounts.idle();
      const outbox = (await (await fetch(`${https.httpUrl}/dev/outbox`)).json()) as {
        messages: { text: string }[];
      };
      const token = /\?token=([A-Za-z0-9_-]{43})/.exec(outbox.messages.at(-1)?.text ?? '')?.[1];
      const verified = await fetch(`${https.httpUrl}/auth/verify-email`, {
        method: 'POST',
        headers: { origin: APP, 'content-type': 'application/json' },
        body: JSON.stringify({ token }),
      });
      expect(verified.headers.getSetCookie()[0]).toMatch(
        /^__Host-kp_session=[\w-]{43}; Path=\/; Max-Age=2592000; HttpOnly; SameSite=Lax; Secure$/,
      );
    } finally {
      await https.server.stop();
    }
  });
});
