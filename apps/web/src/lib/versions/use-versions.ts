import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import * as Y from 'yjs';
import type { SyncClient } from '../sync/sync-client.ts';
import { availableIndexedDB, localVersionSource } from './local-versions.ts';
import { serverVersionSource, type VersionSource } from './version-source.ts';

/** Saves at most this long after the last change while someone edits a local-only document. */
const SETTLE_MS = 2_000;

/** Whether the sync client is syncing `name` now (its workspace syncs and the doc is attached). */
export function useIsSyncing(sync: SyncClient | null, name: string): boolean {
  const source = useMemo(
    () =>
      sync === null
        ? { subscribe: () => () => undefined, getSnapshot: () => false }
        : {
            subscribe: sync.awareness.subscribe,
            getSnapshot: () => sync.messages.isSyncing(name),
          },
    [sync, name],
  );
  return useSyncExternalStore(source.subscribe, source.getSnapshot, source.getSnapshot);
}

/**
 * Where a document's versions live (M5, D54): the server for a synced document, this browser's
 * IndexedDB for a local-only one. Null until the document is open.
 */
export function useVersionSource(
  sync: SyncClient | null,
  name: string,
  doc: Y.Doc | null,
): VersionSource | null {
  const syncing = useIsSyncing(sync, name);
  return useMemo(() => {
    if (doc === null) return null;
    if (syncing && sync !== null) return serverVersionSource(sync.messages, name);
    return localVersionSource(name, { state: () => Y.encodeStateAsUpdate(doc) });
  }, [doc, name, sync, syncing]);
}

/**
 * Automatic versions of a local-only document (the server saves synced documents' itself): a
 * couple of seconds after edits settle (if the last automatic one is old enough), and when the
 * document is left or the page is hidden. Not without IndexedDB: the documents themselves are in
 * memory then, which the app already warns about. Returns whether the last attempt failed.
 */
export function useLocalAutoVersions(
  sync: SyncClient | null,
  name: string,
  doc: Y.Doc | null,
  enabled = true,
): boolean {
  const syncing = useIsSyncing(sync, name);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (doc === null || syncing || !enabled || availableIndexedDB() === null) return;
    const source = localVersionSource(name, { state: () => Y.encodeStateAsUpdate(doc) });
    const record = (idle: boolean): void => {
      source.recordAuto(idle).then(
        () => setFailed(false),
        () => setFailed(true),
      );
    };
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onUpdate = (): void => {
      clearTimeout(timer);
      timer = setTimeout(() => record(false), SETTLE_MS);
    };
    const onHidden = (): void => {
      if (document.visibilityState === 'hidden') record(true);
    };
    doc.on('update', onUpdate);
    document.addEventListener('visibilitychange', onHidden);
    return () => {
      doc.off('update', onUpdate);
      document.removeEventListener('visibilitychange', onHidden);
      clearTimeout(timer);
      record(true);
    };
  }, [doc, name, syncing, enabled]);
  return failed;
}
