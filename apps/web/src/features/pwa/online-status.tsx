import { useOnlineStatus } from './use-online-status.ts';

/**
 * The connection indicator in the header. While local-only, being offline changes nothing for the
 * user's data, and the text says so; from M2 it also reflects the sync connection.
 */
export function OnlineStatus() {
  const online = useOnlineStatus();
  return (
    <p
      role="status"
      className="ml-auto inline-flex items-center gap-2 rounded-full border border-line bg-surface/80 px-3 py-1 text-xs font-medium text-muted shadow-soft transition-colors duration-300"
    >
      <span
        aria-hidden="true"
        className={`inline-block size-2 rounded-full ${online ? 'kp-pulse bg-success' : 'bg-muted'}`}
      />
      {online ? 'Online' : 'Offline: changes are saved on this device'}
    </p>
  );
}
