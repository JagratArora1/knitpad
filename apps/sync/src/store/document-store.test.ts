import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import postgres from 'postgres';
import { afterAll, describe, expect, it } from 'vitest';
import type { DocumentStore } from './document-store.ts';
import { createPostgresStore, normaliseDatabaseUrl } from './postgres-store.ts';
import { createSqliteStore } from './sqlite-store.ts';

const NOTE = 'ws/workspace-01/note/note-0001';
const OTHER = 'ws/workspace-01/note/note-0002';

/** Returns an opener for a fresh, empty database; every call of the opener reopens that same one. */
type FreshDatabase = () => () => Promise<DocumentStore>;

/** The behaviour every DocumentStore must have. Reopening models a server restart. */
function contract(name: string, fresh: FreshDatabase): void {
  describe(`${name} store`, () => {
    it('has nothing for a document it has never stored', async () => {
      const store = await fresh()();
      expect(await store.fetch('ws/workspace-01/note/never-stored')).toBeNull();
      await store.close();
    });

    it('returns exactly the bytes it stored, including zero bytes', async () => {
      const store = await fresh()();
      const state = new Uint8Array([0, 1, 2, 0, 255, 128, 0]);
      await store.store(NOTE, state);
      expect(await store.fetch(NOTE)).toEqual(state);
      await store.close();
    });

    it('replaces the previous state and keeps documents apart', async () => {
      const store = await fresh()();
      await store.store(NOTE, new Uint8Array([1]));
      await store.store(NOTE, new Uint8Array([2, 2]));
      await store.store(OTHER, new Uint8Array([3]));
      expect(await store.fetch(NOTE)).toEqual(new Uint8Array([2, 2]));
      expect(await store.fetch(OTHER)).toEqual(new Uint8Array([3]));
      await store.close();
    });

    it('keeps what it stored after a close and reopen (a server restart)', async () => {
      const open = fresh();
      const state = new Uint8Array(randomBytes(4096));
      const first = await open();
      await first.store(NOTE, state);
      await first.close();
      const second = await open();
      expect(await second.fetch(NOTE)).toEqual(state);
      await second.close();
    });

    it('saves, lists (newest first), fetches and deletes versions, per document', async () => {
      const open = fresh();
      const store = await open();
      const info = (id: string, createdAt: number, kind: 'auto' | 'named' = 'auto') => ({
        id,
        kind,
        label: kind === 'named' ? `Name ${id}` : null,
        createdAt,
        stateHash: `hash-${id}`,
      });
      await store.saveVersion(NOTE, info('version-a', 1_000), new Uint8Array([1, 0, 1]));
      await store.saveVersion(NOTE, info('version-b', 3_000, 'named'), new Uint8Array([2]));
      await store.saveVersion(NOTE, info('version-c', 2_000), new Uint8Array([3]));
      await store.saveVersion(OTHER, info('version-a', 5_000), new Uint8Array([9]));
      await store.close();

      const reopened = await open();
      expect(await reopened.listVersions(NOTE)).toEqual([
        info('version-b', 3_000, 'named'),
        info('version-c', 2_000),
        info('version-a', 1_000),
      ]);
      expect(await reopened.fetchVersion(NOTE, 'version-a')).toEqual(new Uint8Array([1, 0, 1]));
      expect(await reopened.fetchVersion(OTHER, 'version-a')).toEqual(new Uint8Array([9]));
      expect(await reopened.fetchVersion(NOTE, 'version-zz')).toBeNull();
      await reopened.deleteVersions(NOTE, ['version-a', 'version-c', 'version-unknown']);
      await reopened.deleteVersions(NOTE, []);
      expect((await reopened.listVersions(NOTE)).map((v) => v.id)).toEqual(['version-b']);
      expect(await reopened.listVersions(OTHER)).toHaveLength(1);
      await reopened.close();
    });

    it("deletes a workspace's documents and versions, and nothing of another workspace", async () => {
      const store = await fresh()();
      const version = { kind: 'auto' as const, label: null, createdAt: 1_000, stateHash: 'h' };
      // Under LIKE, `ws/workspace_1/%` would also match `ws/workspace-1/`: it must stay.
      const names = {
        note: 'ws/workspace_1/note/note-0001',
        board: 'ws/workspace_1/board/board-001',
        near: 'ws/workspace-1/note/note-0001',
        other: 'ws/workspace-02/note/note-0001',
      };
      for (const name of Object.values(names)) {
        await store.store(name, new Uint8Array([1]));
        await store.saveVersion(name, { ...version, id: 'version-a' }, new Uint8Array([2]));
      }
      await store.deleteWorkspace('workspace_1');
      await store.deleteWorkspace('workspace-99');
      expect(await store.fetch(names.note)).toBeNull();
      expect(await store.fetch(names.board)).toBeNull();
      expect(await store.listVersions(names.note)).toEqual([]);
      expect(await store.fetchVersion(names.board, 'version-a')).toBeNull();
      expect(await store.fetch(names.near)).toEqual(new Uint8Array([1]));
      expect(await store.fetch(names.other)).toEqual(new Uint8Array([1]));
      expect(await store.listVersions(names.near)).toHaveLength(1);
      await expect(store.deleteWorkspace('../bad')).rejects.toThrow(/invalid workspace id/);
      await store.close();
    });

    it('can be closed twice', async () => {
      const store = await fresh()();
      await store.close();
      await expect(store.close()).resolves.toBeUndefined();
    });
  });
}

const sqliteDir = mkdtempSync(join(tmpdir(), 'knitpad-sqlite-'));
afterAll(() => rmSync(sqliteDir, { recursive: true, force: true }));
let sqliteCount = 0;
contract('SQLite', () => {
  sqliteCount += 1;
  // A nested folder that doesn't exist yet: the store creates it.
  const path = join(sqliteDir, `db-${String(sqliteCount)}`, 'knitpad.sqlite');
  return () => Promise.resolve(createSqliteStore(path));
});

/**
 * Postgres runs only when TEST_DATABASE_URL is set (no network in the default test run). Each test
 * uses its own throwaway schema, all dropped afterwards, so existing data is never touched.
 */
const testDatabaseUrl = process.env['TEST_DATABASE_URL'] ?? '';
// Remote databases (Neon wakes from idle, then every statement is a network round trip) need far
// more than the default 5 s per test.
describe.skipIf(testDatabaseUrl === '')('Postgres (TEST_DATABASE_URL)', { timeout: 30_000 }, () => {
  const schemas: string[] = [];
  afterAll(async () => {
    const sql = postgres(normaliseDatabaseUrl(testDatabaseUrl), {
      max: 1,
      onnotice: () => undefined,
    });
    for (const schema of schemas) await sql`DROP SCHEMA IF EXISTS ${sql(schema)} CASCADE`;
    await sql.end();
  });
  contract('Postgres', () => {
    const schema = `knitpad_test_${randomBytes(6).toString('hex')}`;
    schemas.push(schema);
    return () => createPostgresStore(testDatabaseUrl, { schema, maxConnections: 2 });
  });
});

describe('normaliseDatabaseUrl', () => {
  it("drops channel_binding, which Neon adds and postgres.js can't use, and keeps sslmode", () => {
    const url = normaliseDatabaseUrl(
      'postgresql://user:pw@ep-x-pooler.example.neon.tech/db?sslmode=require&channel_binding=require',
    );
    expect(url).toContain('sslmode=require');
    expect(url).not.toContain('channel_binding');
  });
});
