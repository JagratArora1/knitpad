import { HocuspocusProvider } from '@hocuspocus/provider';
import type { Role } from '@knitpad/shared';
import * as Y from 'yjs';
import { issueConnectToken } from '../auth/connect-token.ts';
import { loadConfig } from '../config.ts';
import { openDatabase } from '../db/open-database.ts';
import { createLogger } from '../logger.ts';
import { createSyncServer, type SyncServer, type SyncServerDeps } from '../server.ts';
import { createSqliteStore } from '../store/sqlite-store.ts';
import { TEST_JWT_SECRET } from './secrets.ts';

/**
 * Starts a real sync server on a free port, storing documents and accounts in `sqlitePath`.
 * DEV_AUTH is on unless `extraEnv` turns it off, so tests about sync can use grant tokens
 * (`tokenFor`) without creating accounts; the account tests turn it off.
 */
export async function startServer(
  sqlitePath = ':memory:',
  extraEnv: Record<string, string> = {},
  deps: Partial<Omit<SyncServerDeps, 'store' | 'db'>> = {},
): Promise<{ server: SyncServer; url: string; httpUrl: string }> {
  const config = loadConfig({
    SYNC_HOST: '127.0.0.1',
    SYNC_PORT: '0',
    LOG_LEVEL: 'silent',
    JWT_SECRET: TEST_JWT_SECRET,
    DEV_AUTH: 'true',
    ...extraEnv,
  });
  const server = createSyncServer(config, createLogger(config), {
    store: createSqliteStore(sqlitePath),
    db: await openDatabase({ kind: 'sqlite', path: sqlitePath }),
    ...deps,
  });
  const { port } = await server.start();
  return {
    server,
    url: `ws://127.0.0.1:${String(port)}`,
    httpUrl: `http://127.0.0.1:${String(port)}`,
  };
}

/** A grant token for `workspaceId` with `role`, signed with the test secret (needs DEV_AUTH). */
export function tokenFor(workspaceId: string, role: Role, userId = 'user-1'): Promise<string> {
  return issueConnectToken({ sub: userId, ws: workspaceId, role }, TEST_JWT_SECRET);
}

export interface Client {
  doc: Y.Doc;
  provider: HocuspocusProvider;
}

/**
 * Connects a client to `name`. Resolves once the first sync is done; rejects if the server refuses
 * the connection (authentication failed).
 */
export function connect(url: string, name: string, token: string | null): Promise<Client> {
  const doc = new Y.Doc();
  return new Promise((resolve, reject) => {
    const provider: HocuspocusProvider = new HocuspocusProvider({
      url,
      name,
      document: doc,
      token,
      onSynced: () => resolve({ doc, provider }),
      onAuthenticationFailed: ({ reason }) => {
        provider.destroy();
        reject(new Error(`authentication failed: ${reason}`));
      },
    });
  });
}

/** Waits until every local change of `client` has been acknowledged by the server. */
export async function flushed(client: Client, timeoutMs = 5000): Promise<void> {
  const start = Date.now();
  while (client.provider.hasUnsyncedChanges) {
    if (Date.now() - start > timeoutMs) throw new Error('changes were not synced in time');
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}
