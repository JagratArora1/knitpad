import type { IncomingMessage, ServerResponse } from 'node:http';
import { Server } from '@hocuspocus/server';
import type { SyncConfig } from './config.ts';
import type { Logger } from './logger.ts';

export interface HealthBody {
  status: 'ok';
  service: 'knitpad-sync';
  uptimeSeconds: number;
}

export interface SyncServer {
  /** Starts listening. Resolves with the bound port (useful when the configured port is 0). */
  start(): Promise<{ port: number }>;
  /** Closes connections, flushes pending stores and stops listening. Safe to call twice. */
  stop(): Promise<void>;
}

function sendJson(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  });
  response.end(JSON.stringify(body));
}

/**
 * Answers every plain HTTP request: GET /health, otherwise 404.
 * WebSocket upgrades never reach this function; Hocuspocus handles them.
 */
function handleHttp(request: IncomingMessage, response: ServerResponse, startedAt: number): void {
  const path = new URL(request.url ?? '/', 'http://localhost').pathname;
  if (path === '/health' && (request.method === 'GET' || request.method === 'HEAD')) {
    const body: HealthBody = {
      status: 'ok',
      service: 'knitpad-sync',
      uptimeSeconds: Math.round((Date.now() - startedAt) / 1000),
    };
    sendJson(response, 200, body);
    return;
  }
  sendJson(response, 404, { error: 'not_found' });
}

/**
 * Builds the sync server. M0: a Hocuspocus instance with a health endpoint and
 * no persistence or auth. M2 adds onAuthenticate (JWT), the SQLite store and
 * origin checks; see docs/ARCHITECTURE.md#sync-server.
 */
export function createSyncServer(config: SyncConfig, logger: Logger): SyncServer {
  const startedAt = Date.now();

  const server = new Server({
    name: 'knitpad-sync',
    port: config.port,
    address: config.host,
    quiet: true,
    // index.ts owns signal handling so shutdown is logged and ordered.
    stopOnSignals: false,
    onRequest: ({ request, response }) => {
      handleHttp(request, response, startedAt);
      // Hocuspocus convention: rejecting with no error stops later hooks and
      // the default "Welcome to Hocuspocus!" response, without logging an error.
      // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors
      return Promise.reject();
    },
    onConnect: ({ documentName, socketId }) => {
      logger.debug({ documentName, socketId }, 'client connected');
      return Promise.resolve();
    },
    onDisconnect: ({ documentName, socketId }) => {
      logger.debug({ documentName, socketId }, 'client disconnected');
      return Promise.resolve();
    },
  });

  return {
    async start() {
      await server.listen();
      return { port: server.address.port };
    },
    async stop() {
      await server.destroy();
    },
  };
}
