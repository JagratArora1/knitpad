import type { SyncConfig } from '../config.ts';
import type { DocumentStore } from './document-store.ts';
import { createPostgresStore } from './postgres-store.ts';
import { createSqliteStore } from './sqlite-store.ts';

/** Opens the store the configuration asks for (D30). */
export async function openDocumentStore(storage: SyncConfig['storage']): Promise<DocumentStore> {
  return storage.kind === 'postgres'
    ? createPostgresStore(storage.url)
    : createSqliteStore(storage.path);
}
