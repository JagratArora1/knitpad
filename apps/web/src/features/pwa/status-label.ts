import type { SyncState } from '../../lib/sync/sync-client.ts';

export interface StatusLabel {
  /** What the pill shows. */
  text: string;
  /**
   * What screen readers hear (the pill is a live region). It leaves out the count, which changes
   * with every keystroke offline and would be announced each time.
   */
  spoken: string;
  /** Classes for the dot beside the text. */
  dot: string;
}

const SAVED_HERE = 'Offline: changes are saved on this device';

function changes(n: number): string {
  return n === 1 ? '1 change' : `${n.toLocaleString('en')} changes`;
}

/**
 * What the status pill says (M3, D39), from the browser's connectivity and, with sync on, the
 * socket and the count of changes the server hasn't acknowledged.
 *
 * `showPending` is false while a connected client's pending changes are only milliseconds old, so
 * the pill doesn't flicker to "Syncing…" on every keystroke.
 */
export function statusLabel(
  online: boolean,
  sync: SyncState | null,
  showPending = true,
): StatusLabel {
  // Local-only: no sync server, or nothing open syncs (signed out, or a workspace not published).
  if (sync === null || sync.docs === 0) {
    return online
      ? { text: 'Online', spoken: 'Online', dot: 'kp-pulse bg-success' }
      : { text: SAVED_HERE, spoken: SAVED_HERE, dot: 'bg-muted' };
  }
  if (online && sync.connection === 'connected') {
    if (sync.unsynced > 0 && showPending) {
      return { text: 'Syncing…', spoken: 'Syncing changes', dot: 'bg-accent' };
    }
    return { text: 'All changes synced', spoken: 'All changes synced', dot: 'kp-pulse bg-success' };
  }
  const state = !online
    ? 'Offline'
    : sync.connection === 'connecting'
      ? 'Connecting'
      : 'Reconnecting';
  const dot = online ? 'bg-accent' : 'bg-muted';
  if (sync.unsynced > 0) {
    return {
      text: `${state}, ${changes(sync.unsynced)} not synced`,
      spoken: `${state}. Some changes are not synced yet; they are saved on this device.`,
      dot,
    };
  }
  if (!online) return { text: SAVED_HERE, spoken: SAVED_HERE, dot };
  return { text: `${state}…`, spoken: state, dot };
}
