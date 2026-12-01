import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { DocumentStore } from './document-store.ts';

/**
 * Documents in a SQLite file through Node's built-in `node:sqlite` (development and tests, D30).
 * WAL mode lets reads continue while a store is written. `:memory:` gives a throwaway database.
 */
export function createSqliteStore(path: string): DocumentStore {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA busy_timeout = 5000');
  db.exec(`
    CREATE TABLE IF NOT EXISTS documents (
      name TEXT PRIMARY KEY,
      state BLOB NOT NULL,
      updated_at INTEGER NOT NULL
    ) STRICT
  `);
  const select = db.prepare('SELECT state FROM documents WHERE name = ?');
  const upsert = db.prepare(`
    INSERT INTO documents (name, state, updated_at) VALUES (?, ?, ?)
    ON CONFLICT (name) DO UPDATE SET state = excluded.state, updated_at = excluded.updated_at
  `);
  let closed = false;

  return {
    fetch(name) {
      const row = select.get(name) as { state: Uint8Array } | undefined;
      return Promise.resolve(row === undefined ? null : new Uint8Array(row.state));
    },
    store(name, state) {
      upsert.run(name, state, Date.now());
      return Promise.resolve();
    },
    close() {
      if (!closed) {
        closed = true;
        db.close();
      }
      return Promise.resolve();
    },
  };
}
