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
      className="kp-enter border-b border-accent/40 bg-accent-soft px-4 py-3 text-sm text-ink"
    >
      <p className="mx-auto max-w-6xl sm:px-2">
        This browser isn&apos;t letting knitpad save notes on this device (private browsing or full
        storage). You can keep writing, but notes from now on are lost when you close this tab.
      </p>
    </div>
  );
}
