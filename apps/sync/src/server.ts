import type { IncomingMessage, ServerResponse } from 'node:http';
import { setTimeout as sleep } from 'node:timers/promises';
import { Database } from '@hocuspocus/extension-database';
import {
  ACCESS_ENDED_REASON,
  parseDocName,
  parseVersionRequest,
  SHARE_REVOKED_REASON,
  workspaceDocPrefix,
  type VersionReply,
} from '@knitpad/shared';
import { Server } from '@hocuspocus/server';
import * as Y from 'yjs';
import { createAuthRoutes } from './accounts/auth-routes.ts';
import { createAuthService, type AuthService } from './accounts/auth-service.ts';
import { createGoogleClient, type GoogleClient } from './accounts/google.ts';
import { createOutbox, createResendMailer, type Mailer, type Outbox } from './accounts/mailer.ts';
import { createRateLimiter } from './accounts/rate-limit.ts';
import { authorizeConnection, denialReason, type ConnectionContext } from './auth/authorize.ts';
import { DEV_TOKEN_PATH, handleDevToken } from './auth/dev-token.ts';
import type { SyncConfig } from './config.ts';
import type { SqlDatabase } from './db/sql.ts';
import { sendJson } from './http.ts';
import type { Logger } from './logger.ts';
import { createMessageRateLimit } from './message-rate-limit.ts';
import type { DocumentStore } from './store/document-store.ts';
import { createVersionService } from './versions/version-service.ts';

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
  /** The account rules, for tests that set up users and workspaces directly. */
  readonly accounts: AuthService;
}

/** What the server needs besides its configuration. Tests replace the mailer and Google. */
export interface SyncServerDeps {
  store: DocumentStore;
  /** Accounts and workspaces (M4), already migrated (db/open-database.ts). */
  db: SqlDatabase;
  mailer?: Mailer;
  /** Null turns Google off; default: from the configuration. */
  google?: GoogleClient | null;
  now?: () => number;
}

const OUTBOX_PATH = '/dev/outbox';
/** `WebSocket.OPEN`. */
const WS_OPEN = 1;
const VERSIONS_CHANGED: VersionReply = { t: 'versions/changed' };
const PRUNE_INTERVAL_MS = 60 * 60 * 1000;
/** How long an account deletion waits for its workspaces' documents to leave memory (D63). */
const UNLOAD_WAIT_MS = 5_000;
const UNLOAD_POLL_MS = 20;

/** The close of a socket over its message rate limit (D60): an application code, as HTTP 429. */
export const RATE_LIMITED = { code: 4429, reason: 'rate limited' } as const;

/** Thrown from `beforeHandleMessage` so Hocuspocus drops the message and the socket's queue. */
class RateLimitedError extends Error {
  override name = 'RateLimitedError';
  readonly code = RATE_LIMITED.code;
  readonly reason = RATE_LIMITED.reason;
}

/**
 * Builds the sync server: Hocuspocus with plain HTTP routes beside it (`/health`, the account
 * routes, and the development-only `/dev/*`), persisting documents in the document store (SQLite or
 * Postgres, D30) and accounts in `db`. See docs/ARCHITECTURE.md, Components.
 */
export function createSyncServer(
  config: SyncConfig,
  logger: Logger,
  deps: SyncServerDeps,
): SyncServer {
  const startedAt = Date.now();
  const { store, db } = deps;
  let stopped: Promise<void> | undefined;
  /**
   * Workspaces being deleted (D63): their documents' stores are dropped, so a document still in
   * memory can't write its rows back after they are deleted.
   */
  const deleting = new Set<string>();
  /** Store hooks running now; a deletion waits for them before it deletes rows. */
  const storing = new Set<Promise<void>>();
  const isDeleting = (documentName: string): boolean => {
    const workspaceId = parseDocName(documentName)?.workspaceId;
    return workspaceId !== undefined && deleting.has(workspaceId);
  };

  let outbox: Outbox | null = null;
  let mailer: Mailer;
  if (deps.mailer !== undefined) mailer = deps.mailer;
  else if (config.mail.transport === 'resend') {
    mailer = createResendMailer({ apiKey: config.mail.apiKey, from: config.mail.from });
  } else mailer = outbox = createOutbox();
  const google =
    deps.google !== undefined
      ? deps.google
      : config.google === null
        ? null
        : createGoogleClient({
            ...config.google,
            redirectUri: `${config.publicUrl}/auth/google/callback`,
          });
  const messageRate = createMessageRateLimit(config.messageRate);
  const versions = createVersionService({ store, ...(deps.now ? { now: deps.now } : {}) });
  const accounts = createAuthService({
    db,
    mailer,
    appUrl: config.appUrl,
    logger,
    ...(deps.now ? { now: deps.now } : {}),
  });
  const authRoutes = createAuthRoutes({
    service: accounts,
    google,
    limiter: createRateLimiter(deps.now),
    logger,
    jwtSecret: config.jwtSecret,
    allowedOrigins: config.allowedOrigins,
    appUrl: config.appUrl,
    secureCookies: new URL(config.publicUrl).protocol === 'https:',
    trustProxy: config.trustProxy,
    // A revoked link must stop working now, not at the guest's next reconnect: close the document
    // connections opened through it (members' connections are untouched). The client sees the
    // reason and stops syncing that workspace; a new connect with the old grant is refused (D50).
    onShareRevoked: (workspaceId, shareId) => {
      const prefix = workspaceDocPrefix(workspaceId);
      let closed = 0;
      for (const [name, document] of server.hocuspocus.documents) {
        if (!name.startsWith(prefix)) continue;
        for (const connection of [...document.connections.keys()]) {
          const context = connection.context as Partial<ConnectionContext> | undefined;
          if (context?.shareId !== shareId) continue;
          connection.close({ code: 4403, reason: SHARE_REVOKED_REASON });
          closed += 1;
        }
      }
      logger.info({ workspaceId, shareId, closed }, 'share link revoked');
    },
    onAccountDeleted: (userId, workspaceIds) => deleteAccountData(userId, workspaceIds),
    ...(deps.now ? { now: deps.now } : {}),
  });

  /**
   * After an account is deleted (D63): closes the connections to the workspaces it owned, and the
   * account's own connections anywhere else, then deletes those workspaces' documents and versions.
   * Documents left with no connection store (dropped, see `deleting`) and leave memory; the delete
   * waits for that and for stores already running, so nothing writes a row back. Never throws: the
   * account is already gone, and a failure here leaves only rows no one can reach.
   */
  async function deleteAccountData(userId: string, workspaceIds: readonly string[]): Promise<void> {
    const prefixes = workspaceIds.map(workspaceDocPrefix);
    const owned = (name: string): boolean => prefixes.some((prefix) => name.startsWith(prefix));
    for (const id of workspaceIds) deleting.add(id);
    let closed = 0;
    for (const document of [...server.hocuspocus.documents.values()]) {
      const inOwned = owned(document.name);
      for (const connection of [...document.connections.keys()]) {
        const context = connection.context as Partial<ConnectionContext> | undefined;
        if (!inOwned && context?.userId !== userId) continue;
        connection.close({ code: 4403, reason: ACCESS_ENDED_REASON });
        closed += 1;
      }
    }
    try {
      const loaded = (): boolean => [...server.hocuspocus.documents.keys()].some(owned);
      const deadline = Date.now() + UNLOAD_WAIT_MS;
      while (loaded() && Date.now() < deadline) await sleep(UNLOAD_POLL_MS);
      const unloaded = !loaded();
      await Promise.allSettled([...storing]);
      for (const id of workspaceIds) await store.deleteWorkspace(id);
      // A document still in memory (an unusually slow unload) keeps its workspace's stores
      // dropped until the server restarts, rather than writing its rows back.
      if (unloaded) for (const id of workspaceIds) deleting.delete(id);
      logger.info(
        { userId, workspaces: workspaceIds.length, closed, unloaded },
        'account data deleted',
      );
    } catch (error) {
      logger.error({ err: error, userId }, 'deleting account documents failed');
    }
  }

  /**
   * Answers every plain HTTP request; WebSocket upgrades never reach it (Hocuspocus handles them).
   */
  async function handleHttp(request: IncomingMessage, response: ServerResponse): Promise<void> {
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
    if (await authRoutes(request, response)) return;
    if (path === DEV_TOKEN_PATH && config.devAuth) {
      await handleDevToken(request, response, {
        secret: config.jwtSecret,
        allowedOrigins: config.allowedOrigins,
      });
      return;
    }
    // The outbox shows emails and their links: only when mail goes nowhere else (never in
    // production, config.ts), and only to clients that can reach this port.
    if (path === OUTBOX_PATH && outbox !== null) {
      sendJson(response, 200, { messages: outbox.messages() });
      return;
    }
    sendJson(response, 404, { error: 'not_found' });
  }

  const server = new Server({
    name: 'knitpad-sync',
    port: config.port,
    address: config.host,
    quiet: true,
    // index.ts owns signal handling so shutdown is logged and ordered.
    stopOnSignals: false,
    onRequest: async ({ request, response }) => {
      await handleHttp(request, response);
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
    // Every connection must present a valid connect token (D32). Members get their role from the
    // memberships table (D48); viewers are read-only, so Hocuspocus drops their document updates.
    onAuthenticate: async ({ token, documentName, connectionConfig, socketId }) => {
      try {
        const context: ConnectionContext = await authorizeConnection(
          { token, documentName },
          config.jwtSecret,
          {
            roleIn: (workspaceId, userId) => accounts.roleIn(workspaceId, userId),
            shareRole: (shareId, workspaceId) => accounts.shareRole(shareId, workspaceId),
            devGrants: config.devAuth,
          },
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
    // A socket over its message rate (D60) is closed, all its documents at once; the client
    // reconnects after its backoff and resyncs. The message that went over is not applied.
    beforeHandleMessage: ({ documentName, socketId, connection }) => {
      if (messageRate.take(socketId)) return Promise.resolve();
      if (connection.webSocket.readyState === WS_OPEN) {
        logger.warn({ documentName, socketId, reason: 'rate-limited' }, 'socket closed');
        connection.webSocket.close(RATE_LIMITED.code, RATE_LIMITED.reason);
      }
      return Promise.reject(new RateLimitedError('message rate limit exceeded'));
    },
    onDisconnect: ({ documentName, socketId }) => {
      logger.debug({ documentName, socketId }, 'client disconnected');
      return Promise.resolve();
    },
    // Version history requests over the document's own connection (M5, D54), so the connection's
    // role applies: anyone on the document can list and read versions; viewers can't name one.
    onStateless: async ({ connection, documentName, document, payload }) => {
      const request = parseVersionRequest(payload);
      if (request === null) return;
      const context = connection.context as Partial<ConnectionContext> | undefined;
      try {
        const { reply, changed } = await versions.handle(request, {
          name: documentName,
          readOnly: context?.readOnly !== false,
          state: () => Y.encodeStateAsUpdate(document),
        });
        connection.sendStateless(JSON.stringify(reply));
        if (changed) document.broadcastStateless(JSON.stringify(VERSIONS_CHANGED));
      } catch (error) {
        logger.error({ err: error, documentName, request: request.t }, 'version request failed');
        connection.sendStateless(
          JSON.stringify({ t: 'versions/error', req: request.req, error: 'failed' }),
        );
      }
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
        store: async ({ documentName, state, clientsCount, document }) => {
          if (isDeleting(documentName)) return;
          const run = (async () => {
            try {
              await store.store(documentName, state);
            } catch (error) {
              // Never log the state itself: it is the document's content.
              logger.error({ err: error, documentName }, 'document store failed');
              throw error;
            }
            // Automatic versions (D54): a failure here must not fail the store itself.
            try {
              if (await versions.afterStore(documentName, state, clientsCount === 0)) {
                document.broadcastStateless(JSON.stringify(VERSIONS_CHANGED));
              }
            } catch (error) {
              logger.error({ err: error, documentName }, 'automatic version failed');
            }
          })();
          storing.add(run);
          try {
            await run;
          } finally {
            storing.delete(run);
          }
        },
      }),
    ],
  });

  // Expired sessions and links are refused on read; this only keeps the tables small.
  const prune = (): void => {
    accounts.pruneExpired().catch((error: unknown) => {
      logger.error({ err: error }, 'pruning expired sessions failed');
    });
  };
  let pruneTimer: ReturnType<typeof setInterval> | undefined;

  return {
    accounts,
    async start() {
      await server.listen();
      prune();
      pruneTimer = setInterval(prune, PRUNE_INTERVAL_MS);
      pruneTimer.unref();
      return { port: server.address.port };
    },
    stop() {
      clearInterval(pruneTimer);
      // destroy() flushes the debounced stores before the stores close.
      stopped ??= server
        .destroy()
        .then(() => accounts.idle())
        .then(() => Promise.all([store.close(), db.close()]))
        .then(() => undefined);
      return stopped;
    },
  };
}
