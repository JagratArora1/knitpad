import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadConfig } from '../config.ts';
import type { SyncServer } from '../server.ts';
import { connect, startServer } from '../test/harness.ts';
import { TEST_JWT_SECRET } from '../test/secrets.ts';
import { verifyConnectToken } from './connect-token.ts';

const WORKSPACE = 'workspace-01';
const ALLOWED = 'http://localhost:5173';

function post(httpUrl: string, body: unknown, origin = ALLOWED): Promise<Response> {
  return fetch(`${httpUrl}/dev/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

describe('DEV_AUTH configuration', () => {
  it('is off unless asked for, and refused in production', () => {
    expect(loadConfig({ JWT_SECRET: TEST_JWT_SECRET }).devAuth).toBe(false);
    expect(loadConfig({ JWT_SECRET: TEST_JWT_SECRET, DEV_AUTH: 'true' }).devAuth).toBe(true);
    expect(() =>
      loadConfig({ JWT_SECRET: TEST_JWT_SECRET, DEV_AUTH: 'true', NODE_ENV: 'production' }),
    ).toThrow(/DEV_AUTH=true is not allowed when NODE_ENV=production/);
  });
});

describe('POST /dev/token when disabled', () => {
  it('does not exist', async () => {
    const { server, httpUrl } = await startServer(':memory:', { DEV_AUTH: 'false' });
    const response = await post(httpUrl, { workspaceId: WORKSPACE });
    expect(response.status).toBe(404);
    await server.stop();
  });
});

describe('POST /dev/token when enabled', () => {
  let server: SyncServer;
  let url: string;
  let httpUrl: string;

  beforeAll(async () => {
    ({ server, url, httpUrl } = await startServer(':memory:', { DEV_AUTH: 'true' }));
  });
  afterAll(async () => {
    await server.stop();
  });

  it('issues an owner token for a workspace that the server then accepts', async () => {
    const response = await post(httpUrl, { workspaceId: WORKSPACE, userId: 'browser-1' });
    expect(response.status).toBe(200);
    expect(response.headers.get('access-control-allow-origin')).toBe(ALLOWED);
    const { token } = (await response.json()) as { token: string };
    expect(await verifyConnectToken(token, TEST_JWT_SECRET)).toMatchObject({
      sub: 'browser-1',
      ws: WORKSPACE,
      role: 'owner',
    });
    const client = await connect(url, `ws/${WORKSPACE}/note/note-0001`, token);
    client.provider.destroy();
  });

  it('issues a viewer token when asked', async () => {
    const response = await post(httpUrl, { workspaceId: WORKSPACE, role: 'viewer' });
    const { token } = (await response.json()) as { token: string };
    expect((await verifyConnectToken(token, TEST_JWT_SECRET)).role).toBe('viewer');
  });

  it('rejects bad input without echoing it', async () => {
    expect((await post(httpUrl, { workspaceId: '../x' })).status).toBe(400);
    expect((await post(httpUrl, { workspaceId: WORKSPACE, role: 'admin' })).status).toBe(400);
    expect((await post(httpUrl, '{not json')).status).toBe(400);
    expect((await post(httpUrl, { workspaceId: WORKSPACE, name: 'x'.repeat(5000) })).status).toBe(
      413,
    );
    const get = await fetch(`${httpUrl}/dev/token`);
    expect(get.status).toBe(405);
  });

  it('answers CORS preflight for allowed origins only', async () => {
    const allowed = await fetch(`${httpUrl}/dev/token`, {
      method: 'OPTIONS',
      headers: { origin: ALLOWED, 'access-control-request-method': 'POST' },
    });
    expect(allowed.status).toBe(204);
    expect(allowed.headers.get('access-control-allow-origin')).toBe(ALLOWED);
    const other = await fetch(`${httpUrl}/dev/token`, {
      method: 'OPTIONS',
      headers: { origin: 'https://evil.example', 'access-control-request-method': 'POST' },
    });
    expect(other.headers.get('access-control-allow-origin')).toBeNull();
  });
});
