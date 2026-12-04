import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import postgres from 'postgres';
import { afterAll, describe, expect, it } from 'vitest';
import { accountRepository, type User } from '../accounts/account-repository.ts';
import { normaliseDatabaseUrl } from '../store/postgres-store.ts';
import { migrate, MIGRATIONS } from './migrations.ts';
import { openPostgresDatabase } from './postgres-database.ts';
import type { SqlDatabase } from './sql.ts';
import { openSqliteDatabase } from './sqlite-database.ts';

/** Returns an opener for a fresh, empty database; every call of the opener reopens that same one. */
type FreshDatabase = () => () => Promise<SqlDatabase>;

const T0 = 1_800_000_000_000;

function user(id: string, email = `${id}@example.test`): User {
  return { id, email, displayName: id, passwordHash: '$argon2id$stub', createdAt: T0 };
}

async function migrated(open: () => Promise<SqlDatabase>): Promise<SqlDatabase> {
  const db = await open();
  await migrate(db);
  return db;
}

/** The behaviour the account tables must have on every database (D30). */
function contract(name: string, fresh: FreshDatabase): void {
  describe(`${name}: SQL layer and migrations`, () => {
    it('runs queries with ? placeholders and counts changes', async () => {
      const db = await fresh()();
      await db.exec('CREATE TABLE t (k TEXT PRIMARY KEY, n BIGINT)');
      expect(await db.run('INSERT INTO t (k, n) VALUES (?, ?), (?, ?)', ['a', 1, 'b', T0])).toEqual(
        { changes: 2 },
      );
      const rows = await db.all<{ k: string; n: unknown }>('SELECT k, n FROM t ORDER BY k');
      expect(rows.map((row) => [row.k, Number(row.n)])).toEqual([
        ['a', 1],
        ['b', T0],
      ]);
      await db.close();
    });

    it('commits a transaction that resolves and rolls back one that throws', async () => {
      const db = await fresh()();
      await db.exec('CREATE TABLE t (k TEXT PRIMARY KEY)');
      await db.transaction((tx) => tx.run('INSERT INTO t (k) VALUES (?)', ['kept']));
      await expect(
        db.transaction(async (tx) => {
          await tx.run('INSERT INTO t (k) VALUES (?)', ['dropped']);
          throw new Error('abort');
        }),
      ).rejects.toThrow('abort');
      expect(await db.all('SELECT k FROM t')).toEqual([{ k: 'kept' }]);
      await db.close();
    });

    it('keeps other statements out of an open transaction', async () => {
      const db = await fresh()();
      await db.exec('CREATE TABLE t (k TEXT PRIMARY KEY)');
      let release: () => void = () => undefined;
      const paused = new Promise<void>((resolve) => (release = resolve));
      const rolledBack = db.transaction(async (tx) => {
        await tx.run('INSERT INTO t (k) VALUES (?)', ['inside']);
        await paused;
        throw new Error('roll back');
      });
      // Issued while the transaction is open: it must not land inside it (and be rolled back).
      const outside = db.run('INSERT INTO t (k) VALUES (?)', ['outside']);
      release();
      await expect(rolledBack).rejects.toThrow('roll back');
      await outside;
      expect(await db.all('SELECT k FROM t')).toEqual([{ k: 'outside' }]);
      await db.close();
    });

    it('applies each migration once, also across a reopen', async () => {
      const open = fresh();
      const first = await open();
      expect(await migrate(first)).toEqual(MIGRATIONS.map((m) => m.id));
      expect(await migrate(first)).toEqual([]);
      await first.close();
      const second = await open();
      expect(await migrate(second)).toEqual([]);
      await second.close();
    });

    it('can be closed twice', async () => {
      const db = await fresh()();
      await db.close();
      await expect(db.close()).resolves.toBeUndefined();
    });
  });

  describe(`${name}: account repository`, () => {
    it('creates users with unique emails and finds them by id and email', async () => {
      const db = await migrated(fresh());
      const repo = accountRepository(db);
      expect(await repo.createUser(user('ada'))).toEqual(user('ada'));
      expect(await repo.createUser(user('imposter', 'ada@example.test'))).toBeNull();
      expect(await repo.userByEmail('ada@example.test')).toEqual(user('ada'));
      expect(await repo.userById('ada')).toEqual(user('ada'));
      expect(await repo.userById('nobody')).toBeNull();
      await repo.setPasswordHash('ada', '$argon2id$new');
      expect((await repo.userById('ada'))?.passwordHash).toBe('$argon2id$new');
      await db.close();
    });

    it('finds the user of a live session only, and ends sessions', async () => {
      const db = await migrated(fresh());
      const repo = accountRepository(db);
      await repo.createUser(user('ada'));
      await repo.createSession({
        tokenHash: 'h1',
        userId: 'ada',
        createdAt: T0,
        expiresAt: T0 + 10,
      });
      await repo.createSession({
        tokenHash: 'h2',
        userId: 'ada',
        createdAt: T0,
        expiresAt: T0 + 10,
      });
      expect((await repo.sessionUser('h1', T0))?.id).toBe('ada');
      expect(await repo.sessionUser('h1', T0 + 10)).toBeNull();
      expect(await repo.sessionUser('unknown', T0)).toBeNull();
      await repo.deleteSession('h1');
      expect(await repo.sessionUser('h1', T0)).toBeNull();
      expect((await repo.sessionUser('h2', T0))?.id).toBe('ada');
      await repo.deleteSessionsOf('ada');
      expect(await repo.sessionUser('h2', T0)).toBeNull();
      await db.close();
    });

    it('uses a pending sign-up once, and not after it expires', async () => {
      const db = await migrated(fresh());
      const repo = accountRepository(db);
      const pending = {
        email: 'ada@example.test',
        displayName: 'Ada',
        passwordHash: '$argon2id$p',
        expiresAt: T0 + 100,
      };
      await repo.createPendingSignUp({ ...pending, tokenHash: 'live', createdAt: T0 });
      await repo.createPendingSignUp({ ...pending, tokenHash: 'other', createdAt: T0 });
      await repo.createPendingSignUp({ ...pending, tokenHash: 'old', createdAt: T0 });
      expect(await repo.consumePendingSignUp('live', T0 + 1)).toEqual(pending);
      expect(await repo.consumePendingSignUp('live', T0 + 1)).toBeNull();
      expect(await repo.consumePendingSignUp('old', T0 + 100)).toBeNull();
      await repo.deletePendingSignUpsFor('ada@example.test');
      expect(await repo.consumePendingSignUp('other', T0 + 1)).toBeNull();
      await db.close();
    });

    it('uses a password reset once, and a new one replaces the old', async () => {
      const db = await migrated(fresh());
      const repo = accountRepository(db);
      await repo.createUser(user('ada'));
      const reset = { userId: 'ada', createdAt: T0, expiresAt: T0 + 100 };
      await repo.createPasswordReset({ ...reset, tokenHash: 'r1' });
      await repo.deletePasswordResetsOf('ada');
      await repo.createPasswordReset({ ...reset, tokenHash: 'r2' });
      expect(await repo.consumePasswordReset('r1', T0)).toBeNull();
      expect(await repo.consumePasswordReset('r2', T0 + 100)).toBeNull();
      await repo.createPasswordReset({ ...reset, tokenHash: 'r3' });
      expect(await repo.consumePasswordReset('r3', T0)).toBe('ada');
      expect(await repo.consumePasswordReset('r3', T0)).toBeNull();
      await db.close();
    });

    it('links an OAuth identity to one user', async () => {
      const db = await migrated(fresh());
      const repo = accountRepository(db);
      await repo.createUser(user('ada'));
      await repo.createUser(user('bo'));
      await repo.linkOAuth({ provider: 'google', subject: 'g-1', userId: 'ada', createdAt: T0 });
      // A second link of the same identity is ignored: it stays with its first user.
      await repo.linkOAuth({ provider: 'google', subject: 'g-1', userId: 'bo', createdAt: T0 });
      expect((await repo.userByOAuth('google', 'g-1'))?.id).toBe('ada');
      expect(await repo.userByOAuth('google', 'g-2')).toBeNull();
      await db.close();
    });

    it('creates a workspace with its owner, once, and lists memberships', async () => {
      const db = await migrated(fresh());
      const repo = accountRepository(db);
      await repo.createUser(user('ada'));
      await repo.createUser(user('bo'));
      const created = await db.transaction((tx) =>
        accountRepository(tx).createWorkspace({
          id: 'workspace-a1',
          ownerId: 'ada',
          createdAt: T0,
        }),
      );
      expect(created).toBe(true);
      expect(
        await repo.createWorkspace({ id: 'workspace-a1', ownerId: 'bo', createdAt: T0 + 1 }),
      ).toBe(false);
      await repo.createWorkspace({ id: 'workspace-a2', ownerId: 'ada', createdAt: T0 + 2 });
      expect(await repo.roleIn('workspace-a1', 'ada')).toBe('owner');
      expect(await repo.roleIn('workspace-a1', 'bo')).toBeNull();
      expect(await repo.membershipsOf('ada')).toEqual([
        { workspaceId: 'workspace-a1', role: 'owner' },
        { workspaceId: 'workspace-a2', role: 'owner' },
      ]);
      expect(await repo.membershipsOf('bo')).toEqual([]);
      await db.close();
    });

    it('stores share links by hash, lists live ones, and revokes within their workspace', async () => {
      const db = await migrated(fresh());
      const repo = accountRepository(db);
      await repo.createUser(user('ada'));
      await repo.createWorkspace({ id: 'workspace-a1', ownerId: 'ada', createdAt: T0 });
      await repo.createWorkspace({ id: 'workspace-a2', ownerId: 'ada', createdAt: T0 });
      const link = {
        workspaceId: 'workspace-a1',
        permission: 'view' as const,
        createdBy: 'ada',
        createdAt: T0,
        expiresAt: null,
        revokedAt: null,
      };
      await repo.createShareLink({ ...link, id: 'share-01', tokenHash: 'h1' });
      await repo.createShareLink({
        ...link,
        id: 'share-02',
        tokenHash: 'h2',
        permission: 'edit',
        expiresAt: T0 + 10,
      });
      await repo.createShareLink({ ...link, id: 'share-03', tokenHash: 'h3', createdAt: T0 + 1 });
      expect(await repo.shareLinkByHash('h2')).toEqual({
        ...link,
        id: 'share-02',
        permission: 'edit',
        expiresAt: T0 + 10,
      });
      expect(await repo.shareLinkByHash('nope')).toBeNull();
      expect((await repo.shareLinkById('share-01'))?.permission).toBe('view');
      expect((await repo.liveShareLinks('workspace-a1', T0)).map((l) => l.id)).toEqual([
        'share-01',
        'share-02',
        'share-03',
      ]);
      // Expired at T0 + 10; revoked; and a revoke from another workspace changes nothing.
      expect(await repo.revokeShareLink('workspace-a2', 'share-03', T0 + 5)).toBe(false);
      expect(await repo.revokeShareLink('workspace-a1', 'share-03', T0 + 5)).toBe(true);
      expect(await repo.revokeShareLink('workspace-a1', 'share-03', T0 + 6)).toBe(false);
      expect((await repo.liveShareLinks('workspace-a1', T0 + 10)).map((l) => l.id)).toEqual([
        'share-01',
      ]);
      expect((await repo.shareLinkById('share-03'))?.revokedAt).toBe(T0 + 5);
      // A token hash is unique.
      await expect(
        repo.createShareLink({ ...link, id: 'share-04', tokenHash: 'h1' }),
      ).rejects.toThrow();
      await db.close();
    });

    it('enforces foreign keys: no session for a user that does not exist', async () => {
      const db = await migrated(fresh());
      const repo = accountRepository(db);
      await expect(
        repo.createSession({ tokenHash: 'h', userId: 'ghost', createdAt: T0, expiresAt: T0 + 1 }),
      ).rejects.toThrow();
      await db.close();
    });

    it('prunes expired sessions and links only', async () => {
      const db = await migrated(fresh());
      const repo = accountRepository(db);
      await repo.createUser(user('ada'));
      await repo.createSession({ tokenHash: 'old', userId: 'ada', createdAt: T0, expiresAt: T0 });
      await repo.createSession({
        tokenHash: 'new',
        userId: 'ada',
        createdAt: T0,
        expiresAt: T0 + 9,
      });
      await repo.createPasswordReset({
        tokenHash: 'r',
        userId: 'ada',
        createdAt: T0,
        expiresAt: T0,
      });
      await repo.createPendingSignUp({
        tokenHash: 'p',
        email: 'x@example.test',
        displayName: 'X',
        passwordHash: 'h',
        createdAt: T0,
        expiresAt: T0,
      });
      expect(await repo.pruneExpired(T0)).toBe(3);
      expect((await repo.sessionUser('new', T0))?.id).toBe('ada');
      await db.close();
    });
  });
}

const sqliteDir = mkdtempSync(join(tmpdir(), 'knitpad-db-'));
afterAll(() => rmSync(sqliteDir, { recursive: true, force: true }));
let sqliteCount = 0;
contract('SQLite', () => {
  sqliteCount += 1;
  const path = join(sqliteDir, `db-${String(sqliteCount)}`, 'knitpad.sqlite');
  return () => Promise.resolve(openSqliteDatabase(path));
});

/**
 * Postgres runs only when TEST_DATABASE_URL is set (no network in the default test run). Each test
 * uses its own throwaway schema, all dropped afterwards, so existing data is never touched.
 */
const testDatabaseUrl = process.env['TEST_DATABASE_URL'] ?? '';

/**
 * Neon's pooled endpoint (`-pooler`) refuses a search_path, which the throwaway schemas need, so
 * the suite uses the direct endpoint of the same database (openPostgresDatabase refuses otherwise).
 */
function directUrl(url: string): string {
  const parsed = new URL(url);
  parsed.hostname = parsed.hostname.replace('-pooler.', '.');
  return parsed.toString();
}
describe.skipIf(testDatabaseUrl === '')('Postgres (TEST_DATABASE_URL)', { timeout: 30_000 }, () => {
  const schemas: string[] = [];
  afterAll(async () => {
    const admin = postgres(normaliseDatabaseUrl(directUrl(testDatabaseUrl)), {
      max: 1,
      onnotice: () => undefined,
    });
    for (const schema of schemas) await admin`DROP SCHEMA IF EXISTS ${admin(schema)} CASCADE`;
    await admin.end({ timeout: 5 });
  });
  contract('Postgres', () => {
    const schema = `knitpad_test_${randomBytes(6).toString('hex')}`;
    schemas.push(schema);
    return () => openPostgresDatabase(directUrl(testDatabaseUrl), { schema, maxConnections: 2 });
  });
});
