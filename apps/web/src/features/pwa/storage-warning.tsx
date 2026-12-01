import { useSyncExternalStore } from 'react';
import type { StorageHealth } from '../../lib/local-store/durable-persistence.ts';

/**
 * Warns, once storage has fallen back to memory, that notes written now won't survive closing the
 * tab. Shown as an alert because it is about losing work.
 */
export function StorageWarning({ health }: { health: StorageHealth }) {
  const mode = useSyncExternalStore(health.subscribe, health.getSnapshot, health.getSnapshot);
  if (mode !== 'memory') return null;
  return (
    <div
      role="alert"
      className="border-b border-amber-400 bg-amber-100 px-4 py-3 text-sm text-amber-950 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100"
    >
      <p className="mx-auto max-w-5xl">
        This browser isn&apos;t letting knitpad save notes on this device (private browsing or full
        storage). You can keep writing, but notes from now on are lost when you close this tab.
      </p>
    </div>
  );
}
