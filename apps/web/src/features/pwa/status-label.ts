import type { SyncStatus } from '../../lib/sync/sync-client.ts';

export interface StatusLabel {
  text: string;
  /** Classes for the dot beside the text. */
  dot: string;
}

/** What the status pill says, from the browser's connectivity and (when syncing) the socket. */
export function statusLabel(online: boolean, sync: SyncStatus | null): StatusLabel {
  if (!online) return { text: 'Offline: changes are saved on this device', dot: 'bg-muted' };
  if (sync === null) return { text: 'Online', dot: 'kp-pulse bg-success' };
  if (sync === 'connected') return { text: 'Synced', dot: 'kp-pulse bg-success' };
  if (sync === 'connecting') return { text: 'Connecting…', dot: 'bg-accent' };
  return { text: 'Reconnecting…', dot: 'bg-accent' };
}
