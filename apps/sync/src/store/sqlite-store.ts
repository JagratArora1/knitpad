import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { workspaceDocPrefix, type VersionKind } from '@knitpad/shared';
import type { DocumentStore } from './document-store.ts';

interface VersionRow {
  id: string;
  kind: VersionKind;
  label: string | null;
  created_at: number;
  state_hash: string;
}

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
    ) STRICT;
    CREATE TABLE IF NOT EXISTS versions (
      doc_name TEXT NOT NULL,
      id TEXT NOT NULL,
      kind TEXT NOT NULL CHECK (kind IN ('auto', 'named')),
      label TEXT,
      created_at INTEGER NOT NULL,
      state_hash TEXT NOT NULL,
      state BLOB NOT NULL,
      PRIMARY KEY (doc_name, id)
    ) STRICT;
  `);
  const insertVersion = db.prepare(
    'INSERT INTO versions (doc_name, id, kind, label, created_at, state_hash, state) VALUES (?, ?, ?, ?, ?, ?, ?)',
  );
  const selectVersions = db.prepare(
    'SELECT id, kind, label, created_at, state_hash FROM versions WHERE doc_name = ? ORDER BY created_at DESC, id',
  );
  const selectVersionState = db.prepare('SELECT state FROM versions WHERE doc_name = ? AND id = ?');
  const deleteVersion = db.prepare('DELETE FROM versions WHERE doc_name = ? AND id = ?');
  // A prefix compare, not LIKE: ids may contain `_`, which LIKE treats as a wildcard.
  const deleteDocuments = db.prepare('DELETE FROM documents WHERE substr(name, 1, ?) = ?');
  const deleteDocumentVersions = db.prepare(
    'DELETE FROM versions WHERE substr(doc_name, 1, ?) = ?',
  );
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
    saveVersion(name, version, state) {
      insertVersion.run(
        name,
        version.id,
        version.kind,
        version.label,
        version.createdAt,
        version.stateHash,
        state,
      );
      return Promise.resolve();
    },
    listVersions(name) {
      const rows = selectVersions.all(name) as unknown as VersionRow[];
      return Promise.resolve(
        rows.map((row) => ({
          id: row.id,
          kind: row.kind,
          label: row.label,
          createdAt: row.created_at,
          stateHash: row.state_hash,
        })),
      );
    },
    fetchVersion(name, id) {
      const row = selectVersionState.get(name, id) as { state: Uint8Array } | undefined;
      return Promise.resolve(row === undefined ? null : new Uint8Array(row.state));
    },
    deleteVersions(name, ids) {
      for (const id of ids) deleteVersion.run(name, id);
      return Promise.resolve();
    },
    deleteWorkspace(workspaceId) {
      // Inside then(), so a bad id rejects like the Postgres store instead of throwing.
      return Promise.resolve().then(() => {
        const prefix = workspaceDocPrefix(workspaceId);
        db.exec('BEGIN');
        try {
          deleteDocumentVersions.run(prefix.length, prefix);
          deleteDocuments.run(prefix.length, prefix);
          db.exec('COMMIT');
        } catch (error) {
          db.exec('ROLLBACK');
          throw error;
        }
      });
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
