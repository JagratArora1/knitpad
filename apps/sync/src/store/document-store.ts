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
  /** Releases the connection or file. Called once, after the server has flushed its last stores. */
  close(): Promise<void>;
}
