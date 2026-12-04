import type { SyncConfig } from '../config.ts';
import { migrate } from './migrations.ts';
import { openPostgresDatabase } from './postgres-database.ts';
import type { SqlDatabase } from './sql.ts';
import { openSqliteDatabase } from './sqlite-database.ts';

/**
 * Opens the database for accounts and workspaces (M4) in the configured storage (D30), and brings
 * its schema up to date. It sits beside the document store in the same SQLite file or Postgres
 * database, on its own connection.
 */
export async function openDatabase(storage: SyncConfig['storage']): Promise<SqlDatabase> {
  const db =
    storage.kind === 'postgres'
      ? await openPostgresDatabase(storage.url)
      : openSqliteDatabase(storage.path);
  try {
    await migrate(db);
  } catch (error) {
    await db.close();
    throw error;
  }
  return db;
}
