import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadConfig } from './config.ts';
import { openDatabase } from './db/open-database.ts';
import { createLogger } from './logger.ts';
import { TEST_JWT_SECRET } from './test/secrets.ts';
import { createSyncServer, type HealthBody, type SyncServer } from './server.ts';
import { createSqliteStore } from './store/sqlite-store.ts';

describe('sync server', () => {
  let server: SyncServer;
  let baseUrl: string;

  beforeAll(async () => {
    // Port 0 lets the OS pick a free port so tests never collide with a dev server.
    const config = loadConfig({
      SYNC_HOST: '127.0.0.1',
      SYNC_PORT: '0',
      LOG_LEVEL: 'silent',
      JWT_SECRET: TEST_JWT_SECRET,
    });
    server = createSyncServer(config, createLogger(config), {
      store: createSqliteStore(':memory:'),
      db: await openDatabase({ kind: 'sqlite', path: ':memory:' }),
    });
    const { port } = await server.start();
    baseUrl = `http://127.0.0.1:${String(port)}`;
  });

  afterAll(async () => {
    await server.stop();
  });

  it('answers GET /health with 200 and a JSON body', async () => {
    const response = await fetch(`${baseUrl}/health`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toMatch(/application\/json/);
    expect(response.headers.get('cache-control')).toBe('no-store');
    const body = (await response.json()) as HealthBody;
    expect(body.status).toBe('ok');
    expect(body.service).toBe('knitpad-sync');
    expect(body.uptimeSeconds).toBeGreaterThanOrEqual(0);
  });

  it('returns 404 JSON for unknown paths instead of the Hocuspocus banner', async () => {
    const response = await fetch(`${baseUrl}/nope`);
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: 'not_found' });
  });

  it('stop() is idempotent', async () => {
    const config = loadConfig({ SYNC_PORT: '0', LOG_LEVEL: 'silent', JWT_SECRET: TEST_JWT_SECRET });
    const other = createSyncServer(config, createLogger(config), {
      store: createSqliteStore(':memory:'),
      db: await openDatabase({ kind: 'sqlite', path: ':memory:' }),
    });
    await other.start();
    await Promise.all([other.stop(), other.stop()]);
  });
});
