import postgres from 'postgres';
import { workspaceDocPrefix, type VersionKind, type VersionRecord } from '@knitpad/shared';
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
  await sql`
    CREATE TABLE IF NOT EXISTS ${sql(schema)}.versions (
      doc_name text NOT NULL,
      id text NOT NULL,
      kind text NOT NULL CHECK (kind IN ('auto', 'named')),
      label text,
      created_at bigint NOT NULL,
      state_hash text NOT NULL,
      state bytea NOT NULL,
      PRIMARY KEY (doc_name, id)
    )
  `;
  const table = sql(`${schema}.documents`);
  const versions = sql(`${schema}.versions`);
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
    async saveVersion(name, version, state) {
      await sql`
        INSERT INTO ${versions} (doc_name, id, kind, label, created_at, state_hash, state)
        VALUES (${name}, ${version.id}, ${version.kind}, ${version.label}, ${version.createdAt},
          ${version.stateHash}, ${Buffer.from(state)})
      `;
    },
    async listVersions(name): Promise<VersionRecord[]> {
      const rows = await sql<
        {
          id: string;
          kind: VersionKind;
          label: string | null;
          created_at: string;
          state_hash: string;
        }[]
      >`
        SELECT id, kind, label, created_at, state_hash FROM ${versions}
        WHERE doc_name = ${name} ORDER BY created_at DESC, id
      `;
      return rows.map((row) => ({
        id: row.id,
        kind: row.kind,
        label: row.label,
        // postgres.js returns bigint columns as strings.
        createdAt: Number(row.created_at),
        stateHash: row.state_hash,
      }));
    },
    async fetchVersion(name, id) {
      const rows = await sql<
        { state: Uint8Array }[]
      >`SELECT state FROM ${versions} WHERE doc_name = ${name} AND id = ${id}`;
      const row = rows[0];
      return row === undefined ? null : new Uint8Array(row.state);
    },
    async deleteVersions(name, ids) {
      if (ids.length === 0) return;
      await sql`DELETE FROM ${versions} WHERE doc_name = ${name} AND id IN ${sql([...ids])}`;
    },
    async deleteWorkspace(workspaceId) {
      const prefix = workspaceDocPrefix(workspaceId);
      // starts_with, not LIKE: ids may contain `_`, which LIKE treats as a wildcard.
      await sql.begin(async (tx) => {
        await tx`DELETE FROM ${versions} WHERE starts_with(doc_name, ${prefix})`;
        await tx`DELETE FROM ${table} WHERE starts_with(name, ${prefix})`;
      });
    },
    async close() {
      if (closed) return;
      closed = true;
      await sql.end({ timeout: 5 });
    },
  };
}
