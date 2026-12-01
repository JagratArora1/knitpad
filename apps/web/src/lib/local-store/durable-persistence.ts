import { indexeddbPersistence, type Persistence, type PersistenceFactory } from './local-store.ts';
import { memoryPersistence } from './memory-persistence.ts';

/** Where this device's docs are being kept. `memory` means they are lost when the tab closes. */
export type StorageMode = 'persistent' | 'memory';

/** A live view of the storage mode, for the warning banner (useSyncExternalStore-shaped). */
export interface StorageHealth {
  readonly subscribe: (listener: () => void) => () => void;
  readonly getSnapshot: () => StorageMode;
}

/** The subset of `navigator.storage` used here, so tests can pass a fake. */
export interface PersistableStorage {
  persisted(): Promise<boolean>;
  persist(): Promise<boolean>;
}

export const PERSISTENT_HEALTH: StorageHealth = {
  subscribe: () => () => undefined,
  getSnapshot: () => 'persistent',
};

/** How long IndexedDB may take to open before the doc falls back to memory. */
export const OPEN_TIMEOUT_MS = 10_000;

export interface DurablePersistenceOptions {
  primary?: PersistenceFactory;
  fallback?: PersistenceFactory;
  openTimeoutMs?: number;
  /** Default `navigator.storage`; null when the browser has no StorageManager. */
  storage?: PersistableStorage | null;
}

/**
 * IndexedDB persistence with two safety nets (docs/ARCHITECTURE.md, Failure handling):
 *
 * - If IndexedDB can't open a doc (private browsing, quota, a hang past `openTimeoutMs`), that doc
 *   switches to in-memory storage and `health` reports `memory`, so the app can warn the user.
 * - On the first local edit, it asks the browser once to make storage persistent
 *   (`navigator.storage.persist()`), so notes aren't evicted under storage pressure.
 */
export function durablePersistence(options: DurablePersistenceOptions = {}): {
  factory: PersistenceFactory;
  health: StorageHealth;
} {
  const primary = options.primary ?? indexeddbPersistence;
  const fallback = options.fallback ?? memoryPersistence();
  const openTimeoutMs = options.openTimeoutMs ?? OPEN_TIMEOUT_MS;
  const storage = options.storage === undefined ? defaultStorage() : options.storage;

  let mode: StorageMode = 'persistent';
  const listeners = new Set<() => void>();
  const health: StorageHealth = {
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot: () => mode,
  };
  function switchToMemory(): void {
    if (mode === 'memory') return;
    mode = 'memory';
    for (const listener of listeners) listener();
  }

  let persistRequested = false;
  function requestPersistence(): void {
    if (persistRequested || storage === null) return;
    persistRequested = true;
    void storage
      .persisted()
      .then((already) => (already ? true : storage.persist()))
      .catch(() => false);
  }

  // With the default primary, a browser without IndexedDB at all goes straight to memory.
  const primaryUsable = (): boolean =>
    options.primary !== undefined || typeof globalThis.indexedDB !== 'undefined';

  const factory: PersistenceFactory = (name, doc) => {
    const usable = primaryUsable();
    let active: Persistence = usable ? primary(name, doc) : fallback(name, doc);
    if (!usable) switchToMemory();
    const loadedFrom = new Set<unknown>([active.origin ?? active]);

    const onUpdate = (_update: Uint8Array, origin: unknown): void => {
      // Stored state being loaded is not an edit; anything else is.
      if (loadedFrom.has(origin)) return;
      doc.off('update', onUpdate);
      requestPersistence();
    };
    doc.on('update', onUpdate);

    const opened = withTimeout(active.whenSynced, openTimeoutMs);
    const whenSynced = opened.catch(async () => {
      const failed = active;
      active = fallback(name, doc);
      loadedFrom.add(active.origin ?? active);
      switchToMemory();
      try {
        await failed.destroy();
      } catch {
        // The failed storage may not even have opened; nothing to clean up then.
      }
      return active.whenSynced;
    });

    return {
      whenSynced,
      destroy: async () => {
        doc.off('update', onUpdate);
        await whenSynced.catch(() => undefined);
        await active.destroy();
      },
    };
  };

  return { factory, health };
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`storage did not open within ${String(ms)} ms`)),
      ms,
    );
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error instanceof Error ? error : new Error(String(error)));
      },
    );
  });
}

function defaultStorage(): PersistableStorage | null {
  const manager = globalThis.navigator?.storage;
  if (typeof manager?.persist !== 'function' || typeof manager.persisted !== 'function') {
    return null;
  }
  return manager;
}
