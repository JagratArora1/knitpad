import type { IncomingMessage, ServerResponse } from 'node:http';
import { Database } from '@hocuspocus/extension-database';
import { Server } from '@hocuspocus/server';
import { authorizeConnection, denialReason, type ConnectionContext } from './auth/authorize.ts';
import { DEV_TOKEN_PATH, handleDevToken } from './auth/dev-token.ts';
import type { SyncConfig } from './config.ts';
import type { Logger } from './logger.ts';
import type { DocumentStore } from './store/document-store.ts';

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
 * Answers every plain HTTP request: GET /health, POST /dev/token when enabled (D33), otherwise 404.
 * WebSocket upgrades never reach this function; Hocuspocus handles them.
 */
async function handleHttp(
  request: IncomingMessage,
  response: ServerResponse,
  startedAt: number,
  config: SyncConfig,
): Promise<void> {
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
  if (path === DEV_TOKEN_PATH && config.devAuth) {
    await handleDevToken(request, response, {
      secret: config.jwtSecret,
      allowedOrigins: config.allowedOrigins,
    });
    return;
  }
  sendJson(response, 404, { error: 'not_found' });
}

/**
 * Builds the sync server: Hocuspocus with a health endpoint, persisting documents in `store`
 * (SQLite or Postgres, D30) through the Database extension. Later M2 tasks add onAuthenticate (JWT)
 * and origin checks; see docs/ARCHITECTURE.md#sync-server.
 */
export function createSyncServer(
  config: SyncConfig,
  logger: Logger,
  store: DocumentStore,
): SyncServer {
  const startedAt = Date.now();
  let stopped: Promise<void> | undefined;

  const server = new Server({
    name: 'knitpad-sync',
    port: config.port,
    address: config.host,
    quiet: true,
    // index.ts owns signal handling so shutdown is logged and ordered.
    stopOnSignals: false,
    onRequest: async ({ request, response }) => {
      await handleHttp(request, response, startedAt, config);
      // Hocuspocus convention: rejecting with no error stops later hooks and
      // the default "Welcome to Hocuspocus!" response, without logging an error.
      // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors
      return Promise.reject();
    },
    websocketOptions: { maxPayload: config.maxMessageBytes },
    // Browsers always send Origin: refuse pages from other sites before the upgrade (D34). A client
    // without Origin isn't a browser and could claim any origin, so the token check is what guards it.
    onUpgrade: ({ request, socket }) => {
      const origin = request.headers.origin;
      if (origin === undefined || config.allowedOrigins.includes(origin)) return Promise.resolve();
      logger.info({ reason: 'origin-not-allowed' }, 'upgrade refused');
      const upgradeSocket = socket as { write(data: string): void; destroy(): void };
      upgradeSocket.write(
        'HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n',
      );
      upgradeSocket.destroy();
      // Hocuspocus convention: rejecting with no error stops the upgrade without logging an error.
      // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors
      return Promise.reject();
    },
    // Every connection must present a valid connect token for the document's workspace (D32).
    // Viewers are read-only: Hocuspocus drops their document updates.
    onAuthenticate: async ({ token, documentName, connectionConfig, socketId }) => {
      try {
        const context: ConnectionContext = await authorizeConnection(
          { token, documentName },
          config.jwtSecret,
        );
        connectionConfig.readOnly = context.readOnly;
        logger.debug({ documentName, socketId, role: context.role }, 'connection authorized');
        return context;
      } catch (error) {
        // The reason is a fixed code; the token is never logged.
        logger.info({ documentName, socketId, reason: denialReason(error) }, 'connection refused');
        throw error;
      }
    },
    onConnect: ({ documentName, socketId }) => {
      logger.debug({ documentName, socketId }, 'client connected');
      return Promise.resolve();
    },
    onDisconnect: ({ documentName, socketId }) => {
      logger.debug({ documentName, socketId }, 'client disconnected');
      return Promise.resolve();
    },
    extensions: [
      new Database({
        fetch: async ({ documentName }) => {
          try {
            return await store.fetch(documentName);
          } catch (error) {
            logger.error({ err: error, documentName }, 'document fetch failed');
            throw error;
          }
        },
        store: async ({ documentName, state }) => {
          try {
            await store.store(documentName, state);
          } catch (error) {
            // Never log the state itself: it is the document's content.
            logger.error({ err: error, documentName }, 'document store failed');
            throw error;
          }
        },
      }),
    ],
  });

  return {
    async start() {
      await server.listen();
      return { port: server.address.port };
    },
    stop() {
      // destroy() flushes the debounced stores before the store closes.
      stopped ??= server.destroy().then(() => store.close());
      return stopped;
    },
  };
}
