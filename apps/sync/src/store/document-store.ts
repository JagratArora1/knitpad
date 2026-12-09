import type { VersionRecord } from '@knitpad/shared';

/**
 * Where the sync server keeps each document's Yjs state between connections (D30). Hocuspocus's
 * Database extension calls `fetch` when a document is first opened and `store` (debounced) after
 * changes, always with the whole encoded state, so a store replaces the previous row.
 *
 * Two implementations: SQLite for development and tests (no network), Postgres (Neon) in production.
 */
export interface DocumentStore {
  /** The stored state of a document, or null if it has never been stored. */
  fetch(name: string): Promise<Uint8Array | null>;
  /** Replaces the stored state of a document. */
  store(name: string, state: Uint8Array): Promise<void>;
  /** Saves a version of a document (M5, D54): a full copy of its state. */
  saveVersion(name: string, version: VersionRecord, state: Uint8Array): Promise<void>;
  /** A document's versions, newest first, without their states. */
  listVersions(name: string): Promise<VersionRecord[]>;
  /** One version's state, or null if the document has no such version. */
  fetchVersion(name: string, id: string): Promise<Uint8Array | null>;
  /** Deletes versions of a document (retention). Unknown ids are ignored. */
  deleteVersions(name: string, ids: readonly string[]): Promise<void>;
  /** Deletes every document of a workspace and all their versions (account deletion, D63). */
  deleteWorkspace(workspaceId: string): Promise<void>;
  /** Releases the connection or file. Called once, after the server has flushed its last stores. */
  close(): Promise<void>;
}
