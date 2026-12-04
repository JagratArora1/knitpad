import postgres from 'postgres';
import { normaliseDatabaseUrl } from '../store/postgres-store.ts';
import { numberedPlaceholders, type SqlDatabase, type SqlExecutor, type SqlValue } from './sql.ts';

export interface PostgresDatabaseOptions {
  /** Postgres schema for the tables (tests use a throwaway one). Default `public`. */
  schema?: string;
  /** Connections in the pool. Default 5. */
  maxConnections?: number;
}

const SCHEMA_NAME = /^[a-z_][a-z0-9_]{0,62}$/;

type Sql = postgres.Sql | postgres.TransactionSql;

function executor(sql: Sql): SqlExecutor {
  return {
    async all<Row>(query: string, params: readonly SqlValue[] = []) {
      const rows = await sql.unsafe(numberedPlaceholders(query), [...params]);
      return [...rows] as Row[];
    },
    async run(query, params = []) {
      const result = await sql.unsafe(numberedPlaceholders(query), [...params]);
      return { changes: result.count };
    },
    async exec(query) {
      await sql.unsafe(query);
    },
  };
}

/**
 * The account tables in Postgres (production, Neon; D30). Same connection settings as the
 * document store: Neon's `channel_binding` parameter removed, no prepared statements on the
 * pooled endpoint, tables in `schema`.
 */
export async function openPostgresDatabase(
  url: string,
  options: PostgresDatabaseOptions = {},
): Promise<SqlDatabase> {
  const schema = options.schema ?? 'public';
  if (!SCHEMA_NAME.test(schema)) throw new Error(`invalid schema name: ${JSON.stringify(schema)}`);
  const normalised = normaliseDatabaseUrl(url);
  const sql = postgres(normalised, {
    max: options.maxConnections ?? 5,
    onnotice: () => undefined,
    prepare: !new URL(normalised).hostname.includes('-pooler'),
    // The tables are named without a schema, so search_path must point at `schema`. Neon ignores
    // a bare `search_path` startup parameter and honours `options=-c …` only on its direct
    // endpoint (its pooler refuses it); checked on 2026-12-04, D48. `public` needs neither.
    ...(schema === 'public' ? {} : { connection: { options: `-c search_path=${schema}` } }),
  });
  await sql`CREATE SCHEMA IF NOT EXISTS ${sql(schema)}`;
  // Never write into the wrong schema: if search_path didn't take, refuse to open.
  const [row] = await sql<{ schema: string | null }[]>`SELECT current_schema() AS schema`;
  if (row?.schema !== schema) {
    await sql.end({ timeout: 5 });
    throw new Error(
      `search_path was not applied (current schema ${JSON.stringify(row?.schema ?? null)}, wanted ${JSON.stringify(schema)}); use a direct, non-pooled connection for a schema other than public`,
    );
  }
  const outer = executor(sql);
  let closed = false;
  return {
    dialect: 'postgres',
    ...outer,
    transaction: async <T>(fn: (tx: SqlExecutor) => Promise<T>): Promise<T> =>
      // postgres.js commits when the callback resolves and rolls back when it throws.
      (await sql.begin((tx) => fn(executor(tx)))) as T,
    async close() {
      if (closed) return;
      closed = true;
      await sql.end({ timeout: 5 });
    },
  };
}
