/**
 * A small SQL interface for the account tables (M4), with one implementation per database (D30):
 * SQLite through `node:sqlite` for development and tests, Postgres through postgres.js in
 * production. Queries are written once, with `?` placeholders, in SQL that both databases accept;
 * only table definitions differ (see migrations.ts).
 */
export type SqlValue = string | number | null;

export interface SqlExecutor {
  /** Runs a query and returns its rows. */
  all<Row>(sql: string, params?: readonly SqlValue[]): Promise<Row[]>;
  /** Runs a statement and returns how many rows it changed. */
  run(sql: string, params?: readonly SqlValue[]): Promise<{ changes: number }>;
  /** Runs one or more statements without parameters (table definitions). */
  exec(sql: string): Promise<void>;
}

export interface SqlDatabase extends SqlExecutor {
  readonly dialect: 'sqlite' | 'postgres';
  /**
   * Runs `fn` in a transaction: committed if it resolves, rolled back if it throws. Inside `fn`, use
   * only `tx`; the outer database waits for the transaction to finish.
   */
  transaction<T>(fn: (tx: SqlExecutor) => Promise<T>): Promise<T>;
  /** Closes the connection. Safe to call twice. */
  close(): Promise<void>;
}

/** Postgres numbers its parameters (`$1`); the shared SQL uses `?`, which never appears in literals. */
export function numberedPlaceholders(sql: string): string {
  let index = 0;
  return sql.replace(/\?/g, () => {
    index += 1;
    return `$${String(index)}`;
  });
}

/** Reads a numeric column: postgres.js returns `bigint` columns as strings. */
export function toNumber(value: unknown): number {
  const number = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(number)) throw new Error('expected a numeric column');
  return number;
}

/** Reads a nullable numeric column. */
export function toNumberOrNull(value: unknown): number | null {
  return value === null || value === undefined ? null : toNumber(value);
}
