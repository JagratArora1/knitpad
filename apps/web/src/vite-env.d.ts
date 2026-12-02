/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** The sync server's WebSocket URL (ws:// or wss://). Unset: the app runs local-only. */
  readonly VITE_SYNC_URL?: string;
}

/** True only in builds made with KNITPAD_TEST_HOOK=1 (Playwright's); see vite.config.ts (D44). */
declare const __KNITPAD_TEST_HOOK__: boolean;

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
