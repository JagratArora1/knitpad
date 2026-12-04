import { useEffect, useState, useSyncExternalStore } from 'react';
import type { SyncState, SyncStatusSource } from '../../lib/sync/sync-client.ts';
import { statusLabel } from './status-label.ts';
import { useOnlineStatus } from './use-online-status.ts';

const DISCONNECTED_STATE: SyncState = { connection: 'disconnected', docs: 0, unsynced: 0 };
const DISCONNECTED: SyncStatusSource = {
  subscribe: () => () => undefined,
  getSnapshot: () => DISCONNECTED_STATE,
};

/** How long a connected client's changes stay unacknowledged before the pill says "Syncing…". */
export const PENDING_DELAY_MS = 800;

/** True once `active` has stayed true for `delayMs`. */
function useLasting(active: boolean, delayMs: number): boolean {
  const [lasted, setLasted] = useState(false);
  useEffect(() => {
    if (!active) return undefined;
    const timer = setTimeout(() => setLasted(true), delayMs);
    return () => {
      clearTimeout(timer);
      setLasted(false);
    };
  }, [active, delayMs]);
  return active && lasted;
}

/**
 * The connection indicator in the header. Local-only, it shows whether the browser is online. With
 * sync on, it shows "All changes synced", or, offline or disconnected, how many changes are waiting
 * to sync (M3, D39); they are always saved on this device first.
 */
export function OnlineStatus({ sync }: { sync: SyncStatusSource | null }) {
  const online = useOnlineStatus();
  const source = sync ?? DISCONNECTED;
  const state = useSyncExternalStore(source.subscribe, source.getSnapshot, source.getSnapshot);
  const pending = online && state.connection === 'connected' && state.unsynced > 0;
  const showPending = useLasting(pending, PENDING_DELAY_MS);
  const label = statusLabel(online, sync === null ? null : state, showPending);
  return (
    <p
      role="status"
      className="ml-auto inline-flex items-center gap-2 rounded-full border border-line bg-surface/80 px-3 py-1 text-xs font-medium text-muted shadow-soft transition-colors duration-300"
    >
      <span
        aria-hidden="true"
        className={`inline-block size-2 rounded-full transition-colors duration-300 ${label.dot}`}
      />
      {/* The count changes with each keystroke offline, so it is shown but not announced. */}
      <span aria-hidden="true" key={label.spoken} className="kp-enter tabular-nums">
        {label.text}
      </span>
      <span className="sr-only">{label.spoken}</span>
    </p>
  );
}
