import type { SqlDatabase } from './sql.ts';

/**
 * Schema changes for the account tables, applied in order and recorded in `schema_migrations`.
 * A migration is never edited once merged: change the schema with a new one. Each has a SQLite and
 * a Postgres version; they differ only in column types (SQLite `STRICT` tables take INTEGER,
 * Postgres BIGINT for millisecond timestamps). Every timestamp is milliseconds since the epoch.
 *
 * The `documents` table is still created by the document store itself (D31).
 */
export interface Migration {
  readonly id: number;
  readonly name: string;
  readonly sqlite: string;
  readonly postgres: string;
}

function accountsTables(types: { int: string; strict: string }): string {
  const { int, strict } = types;
  return `
    CREATE TABLE users (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      display_name TEXT NOT NULL,
      password_hash TEXT,
      created_at ${int} NOT NULL
    )${strict};
    CREATE TABLE oauth_accounts (
      provider TEXT NOT NULL,
      subject TEXT NOT NULL,
      user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
      created_at ${int} NOT NULL,
      PRIMARY KEY (provider, subject)
    )${strict};
    CREATE INDEX oauth_accounts_user ON oauth_accounts (user_id);
    CREATE TABLE sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
      created_at ${int} NOT NULL,
      expires_at ${int} NOT NULL
    )${strict};
    CREATE INDEX sessions_user ON sessions (user_id);
    CREATE INDEX sessions_expiry ON sessions (expires_at);
    CREATE TABLE pending_signups (
      token_hash TEXT PRIMARY KEY,
      email TEXT NOT NULL,
      display_name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      created_at ${int} NOT NULL,
      expires_at ${int} NOT NULL
    )${strict};
    CREATE INDEX pending_signups_email ON pending_signups (email);
    CREATE INDEX pending_signups_expiry ON pending_signups (expires_at);
    CREATE TABLE password_resets (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
      created_at ${int} NOT NULL,
      expires_at ${int} NOT NULL
    )${strict};
    CREATE INDEX password_resets_user ON password_resets (user_id);
    CREATE INDEX password_resets_expiry ON password_resets (expires_at);
    CREATE TABLE workspaces (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL REFERENCES users (id),
      created_at ${int} NOT NULL
    )${strict};
    CREATE TABLE memberships (
      workspace_id TEXT NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
      role TEXT NOT NULL CHECK (role IN ('owner', 'editor', 'viewer')),
      created_at ${int} NOT NULL,
      PRIMARY KEY (workspace_id, user_id)
    )${strict};
    CREATE INDEX memberships_user ON memberships (user_id);
  `;
}

function shareLinksTable(types: { int: string; strict: string }): string {
  const { int, strict } = types;
  return `
    CREATE TABLE share_links (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL UNIQUE,
      permission TEXT NOT NULL CHECK (permission IN ('view', 'edit')),
      created_by TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
      created_at ${int} NOT NULL,
      expires_at ${int},
      revoked_at ${int}
    )${strict};
    CREATE INDEX share_links_workspace ON share_links (workspace_id);
  `;
}

export const MIGRATIONS: readonly Migration[] = [
  {
    id: 1,
    name: 'users, sign-in, sessions, pending sign-ups, password resets, workspaces (M4)',
    sqlite: accountsTables({ int: 'INTEGER', strict: ' STRICT' }),
    postgres: accountsTables({ int: 'BIGINT', strict: '' }),
  },
  {
    id: 2,
    name: 'share links (M4)',
    sqlite: shareLinksTable({ int: 'INTEGER', strict: ' STRICT' }),
    postgres: shareLinksTable({ int: 'BIGINT', strict: '' }),
  },
];

/** Postgres advisory lock key, so two servers starting at once don't migrate twice. */
const MIGRATION_LOCK = 4_811_207;

/**
 * Applies every migration the database hasn't seen, each in its own transaction with its record.
 * Returns the ids it applied.
 */
export async function migrate(
  db: SqlDatabase,
  migrations: readonly Migration[] = MIGRATIONS,
  now: () => number = Date.now,
): Promise<number[]> {
  const int = db.dialect === 'sqlite' ? 'INTEGER' : 'BIGINT';
  await db.exec(
    `CREATE TABLE IF NOT EXISTS schema_migrations (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at ${int} NOT NULL
    )`,
  );
  const applied: number[] = [];
  for (const migration of migrations) {
    const ran = await db.transaction(async (tx) => {
      if (db.dialect === 'postgres') {
        await tx.all('SELECT pg_advisory_xact_lock(?)', [MIGRATION_LOCK]);
      }
      const seen = await tx.all('SELECT id FROM schema_migrations WHERE id = ?', [migration.id]);
      if (seen.length > 0) return false;
      await tx.exec(db.dialect === 'sqlite' ? migration.sqlite : migration.postgres);
      await tx.run('INSERT INTO schema_migrations (id, name, applied_at) VALUES (?, ?, ?)', [
        migration.id,
        migration.name,
        now(),
      ]);
      return true;
    });
    if (ran) applied.push(migration.id);
  }
  return applied;
}
