import { useOnlineStatus } from './use-online-status.ts';

/**
 * The connection indicator in the header. While local-only, being offline changes nothing for the
 * user's data, and the text says so; from M2 it also reflects the sync connection.
 */
export function OnlineStatus() {
  const online = useOnlineStatus();
  return (
    <p role="status" className="ml-auto flex items-center gap-2 text-sm">
      <span
        aria-hidden="true"
        className={`inline-block size-2 rounded-full ${online ? 'bg-emerald-600' : 'bg-stone-500'}`}
      />
      {online ? 'Online' : 'Offline: changes are saved on this device'}
    </p>
  );
}
