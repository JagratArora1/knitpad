/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** The sync server's WebSocket URL (ws:// or wss://). Unset: the app runs local-only. */
  readonly VITE_SYNC_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
