import { request } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { SyncServer } from './server.ts';
import { startServer } from './test/harness.ts';

const ALLOWED = 'http://localhost:5173';

/** Sends a raw WebSocket upgrade request; resolves 101 if upgraded, else the HTTP status. */
function upgrade(httpUrl: string, origin: string | undefined): Promise<number> {
  return new Promise((resolve, reject) => {
    const req = request(`${httpUrl}/`, {
      headers: {
        Connection: 'Upgrade',
        Upgrade: 'websocket',
        'Sec-WebSocket-Version': '13',
        'Sec-WebSocket-Key': 'dGhlIHNhbXBsZSBub25jZQ==',
        ...(origin === undefined ? {} : { Origin: origin }),
      },
    });
    req.on('upgrade', (_response, socket) => {
      socket.destroy();
      resolve(101);
    });
    req.on('response', (response) => {
      response.resume();
      resolve(response.statusCode ?? 0);
    });
    req.on('error', reject);
    req.end();
  });
}

describe('WebSocket origin check and message cap', () => {
  let server: SyncServer;
  let url: string;
  let httpUrl: string;

  beforeAll(async () => {
    ({ server, url, httpUrl } = await startServer(':memory:', { SYNC_MAX_MESSAGE_BYTES: '2048' }));
  });
  afterAll(async () => {
    await server.stop();
  });

  it('refuses an upgrade from a page on another site', async () => {
    expect(await upgrade(httpUrl, 'https://evil.example')).toBe(403);
  });

  it('accepts an allowed origin, and a client without Origin (not a browser)', async () => {
    expect(await upgrade(httpUrl, ALLOWED)).toBe(101);
    expect(await upgrade(httpUrl, undefined)).toBe(101);
  });

  it('closes a connection that sends a message over the cap', async () => {
    // No token needed: an oversized message is refused before anything parses it.
    const socket = new WebSocket(url);
    await new Promise<void>((resolve, reject) => {
      socket.addEventListener('open', () => resolve());
      socket.addEventListener('error', () => reject(new Error('could not connect')));
    });
    const closed = new Promise<number>((resolve) => {
      socket.addEventListener('close', (event) => resolve(event.code));
    });
    socket.send(new Uint8Array(4096));
    expect(await closed).toBe(1009);
  });
});
