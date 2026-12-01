import { useSyncExternalStore } from 'react';
import type { SyncStatusSource } from '../../lib/sync/sync-client.ts';
import { statusLabel } from './status-label.ts';
import { useOnlineStatus } from './use-online-status.ts';

const DISCONNECTED: SyncStatusSource = {
  subscribe: () => () => undefined,
  getSnapshot: () => 'disconnected',
};

/**
 * The connection indicator in the header. Local-only, it shows whether the browser is online; with
 * sync on (M2), it shows the sync connection. Offline, it says changes are kept on this device.
 */
export function OnlineStatus({ sync }: { sync: SyncStatusSource | null }) {
  const online = useOnlineStatus();
  const source = sync ?? DISCONNECTED;
  const syncStatus = useSyncExternalStore(source.subscribe, source.getSnapshot, source.getSnapshot);
  const label = statusLabel(online, sync === null ? null : syncStatus);
  return (
    <p
      role="status"
      className="ml-auto inline-flex items-center gap-2 rounded-full border border-line bg-surface/80 px-3 py-1 text-xs font-medium text-muted shadow-soft transition-colors duration-300"
    >
      <span aria-hidden="true" className={`inline-block size-2 rounded-full ${label.dot}`} />
      {label.text}
    </p>
  );
}
