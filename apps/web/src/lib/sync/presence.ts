import { useMemo, useSyncExternalStore } from 'react';
import type { Awareness } from 'y-protocols/awareness';
import type { Identity } from './identity.ts';
import type { AwarenessSource } from './sync-client.ts';

/** Someone else in a note, as shown in the avatar stack. */
export interface Peer {
  id: string;
  name: string;
  color: string;
}

const NONE: Peer[] = [];

/**
 * The other people in a doc, from awareness states: one entry per person (several tabs collapse
 * into one), without this client, sorted by name. Awareness is untrusted: malformed states are
 * skipped and names are capped.
 */
export function peersFrom(awareness: Awareness): Peer[] {
  const ownId = (awareness.getLocalState()?.['user'] as Partial<Identity> | undefined)?.id;
  const byId = new Map<string, Peer>();
  for (const [clientId, state] of awareness.getStates()) {
    if (clientId === awareness.clientID) continue;
    const user = state['user'] as Partial<Identity> | undefined;
    if (typeof user?.id !== 'string' || typeof user.name !== 'string') continue;
    if (user.id === ownId) continue;
    const color =
      typeof user.color === 'string' && /^#[0-9a-f]{6}$/i.test(user.color) ? user.color : '#57534e';
    byId.set(user.id, { id: user.id, name: user.name.slice(0, 80), color });
  }
  return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** Live list of the other people in a doc; empty while the doc isn't syncing. */
export function usePeers(awareness: Awareness | null): Peer[] {
  const source = useMemo(() => {
    if (awareness === null) return { subscribe: () => () => undefined, getSnapshot: () => NONE };
    let snapshot = peersFrom(awareness);
    return {
      subscribe: (listener: () => void) => {
        snapshot = peersFrom(awareness);
        const onChange = (): void => {
          snapshot = peersFrom(awareness);
          listener();
        };
        awareness.on('change', onChange);
        return () => awareness.off('change', onChange);
      },
      getSnapshot: () => snapshot,
    };
  }, [awareness]);
  return useSyncExternalStore(source.subscribe, source.getSnapshot, source.getSnapshot);
}

/** The awareness of the doc called `name`, once the sync client is syncing it; null otherwise. */
export function useDocAwareness(
  sync: { awareness: AwarenessSource } | null,
  name: string,
): Awareness | null {
  const source = useMemo(
    () =>
      sync === null
        ? { subscribe: () => () => undefined, getSnapshot: () => null }
        : {
            subscribe: sync.awareness.subscribe,
            getSnapshot: () => sync.awareness.get(name),
          },
    [sync, name],
  );
  return useSyncExternalStore(source.subscribe, source.getSnapshot, source.getSnapshot);
}
