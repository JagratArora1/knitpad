import postgres from 'postgres';
import type { DocumentStore } from './document-store.ts';

export interface PostgresStoreOptions {
  /** Postgres schema for the tables (tests use a throwaway one). Default `public`. */
  schema?: string;
  /** Connections in the pool. Default 5. */
  maxConnections?: number;
}

const SCHEMA_NAME = /^[a-z_][a-z0-9_]{0,62}$/;

/**
 * Normalises a connection URL for postgres.js: drops `channel_binding`, which Neon's console adds
 * but postgres.js would send to the server as an unknown startup parameter. TLS stays required
 * through `sslmode=require`.
 */
export function normaliseDatabaseUrl(url: string): string {
  const parsed = new URL(url);
  parsed.searchParams.delete('channel_binding');
  return parsed.toString();
}

/**
 * Documents in Postgres (production, Neon; D30). The table is created if missing; later
 * milestones add a migration runner when accounts and workspaces need more tables.
 */
export async function createPostgresStore(
  url: string,
  options: PostgresStoreOptions = {},
): Promise<DocumentStore> {
  const schema = options.schema ?? 'public';
  if (!SCHEMA_NAME.test(schema)) throw new Error(`invalid schema name: ${JSON.stringify(schema)}`);
  const normalised = normaliseDatabaseUrl(url);
  const sql = postgres(normalised, {
    max: options.maxConnections ?? 5,
    onnotice: () => undefined,
    // Neon's pooled endpoint (PgBouncer in transaction mode) can't keep prepared statements.
    prepare: !new URL(normalised).hostname.includes('-pooler'),
    connection: { search_path: schema },
  });
  await sql`CREATE SCHEMA IF NOT EXISTS ${sql(schema)}`;
  await sql`
    CREATE TABLE IF NOT EXISTS ${sql(schema)}.documents (
      name text PRIMARY KEY,
      state bytea NOT NULL,
      updated_at timestamptz NOT NULL DEFAULT now()
    )
  `;
  const table = sql(`${schema}.documents`);
  let closed = false;

  return {
    async fetch(name) {
      const rows = await sql<
        { state: Uint8Array }[]
      >`SELECT state FROM ${table} WHERE name = ${name}`;
      const row = rows[0];
      return row === undefined ? null : new Uint8Array(row.state);
    },
    async store(name, state) {
      await sql`
        INSERT INTO ${table} (name, state, updated_at) VALUES (${name}, ${Buffer.from(state)}, now())
        ON CONFLICT (name) DO UPDATE SET state = excluded.state, updated_at = excluded.updated_at
      `;
    },
    async close() {
      if (closed) return;
      closed = true;
      await sql.end({ timeout: 5 });
    },
  };
}
