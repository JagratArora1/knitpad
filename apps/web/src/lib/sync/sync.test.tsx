import { HocuspocusProviderWebsocket } from '@hocuspocus/provider';
import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { OnlineStatus, PENDING_DELAY_MS } from '../../features/pwa/online-status.tsx';
import { statusLabel } from '../../features/pwa/status-label.ts';
import { createLocalStore, type PersistenceFactory } from '../local-store/local-store.ts';
import { devTokenGetter, httpUrlFor, localUserId, LOCAL_USER_KEY } from './dev-token.ts';
import {
  createSyncClient,
  type ProviderOptions,
  type SyncState,
  type SyncStatus,
  type SyncStatusSource,
} from './sync-client.ts';

const NOTE = 'ws/workspace-01/note/note-0001';

/** An unsigned JWT-shaped token with the given expiry (seconds since epoch). */
function fakeToken(exp: number): string {
  const part = (value: object) => btoa(JSON.stringify(value)).replace(/=+$/, '');
  return `${part({ alg: 'HS256' })}.${part({ exp })}.signature`;
}

const IDENTITY = { id: 'dev-1', name: 'Jade Heron', color: '#047857' };

function state(connection: SyncStatus, unsynced = 0): SyncState {
  return { connection, unsynced };
}

/** A source whose state the test changes with `set`. */
function controlledSource(initial: SyncState) {
  let current = initial;
  const listeners = new Set<() => void>();
  const source: SyncStatusSource = {
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot: () => current,
  };
  const set = (next: SyncState) => {
    current = next;
    for (const listener of listeners) listener();
  };
  return { source, set };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('status pill', () => {
  it('says local-only, synced, syncing, connecting, reconnecting and offline', () => {
    expect(statusLabel(true, null).text).toBe('Online');
    expect(statusLabel(false, null).text).toBe('Offline: changes are saved on this device');
    expect(statusLabel(true, state('connected')).text).toBe('All changes synced');
    expect(statusLabel(true, state('connected', 2)).text).toBe('Syncing…');
    expect(statusLabel(true, state('connected', 2), false).text).toBe('All changes synced');
    expect(statusLabel(true, state('connecting')).text).toBe('Connecting…');
    expect(statusLabel(true, state('disconnected')).text).toBe('Reconnecting…');
    expect(statusLabel(false, state('connected')).text).toBe(
      'Offline: changes are saved on this device',
    );
  });

  it('counts the changes waiting to sync while offline or disconnected', () => {
    expect(statusLabel(false, state('connected', 1)).text).toBe('Offline, 1 change not synced');
    expect(statusLabel(false, state('disconnected', 1234)).text).toBe(
      'Offline, 1,234 changes not synced',
    );
    expect(statusLabel(true, state('disconnected', 3)).text).toBe(
      'Reconnecting, 3 changes not synced',
    );
    expect(statusLabel(true, state('connecting', 2)).text).toBe('Connecting, 2 changes not synced');
    // Screen readers hear the state without the count, which changes on every keystroke.
    expect(statusLabel(false, state('disconnected', 7)).spoken).toBe(
      'Offline. Some changes are not synced yet; they are saved on this device.',
    );
  });

  it('shows the sync state, and announces it without the count', () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const { source } = controlledSource(state('disconnected', 3));
    render(<OnlineStatus sync={source} />);
    const pill = screen.getByRole('status');
    expect(pill).toHaveTextContent('Offline, 3 changes not synced');
    const announced = pill.querySelector('.sr-only');
    expect(announced).toHaveTextContent(
      'Offline. Some changes are not synced yet; they are saved on this device.',
    );
    expect(announced?.textContent).not.toContain('3');
  });

  it('says "Syncing…" only when connected changes stay unacknowledged', () => {
    vi.useFakeTimers();
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    const { source, set } = controlledSource(state('connected'));
    render(<OnlineStatus sync={source} />);
    const pill = screen.getByRole('status');
    expect(pill).toHaveTextContent('All changes synced');

    // A keystroke acknowledged within milliseconds never shows "Syncing…".
    act(() => set(state('connected', 1)));
    act(() => {
      vi.advanceTimersByTime(PENDING_DELAY_MS - 100);
    });
    act(() => set(state('connected', 0)));
    act(() => {
      vi.advanceTimersByTime(PENDING_DELAY_MS);
    });
    expect(pill).toHaveTextContent('All changes synced');

    // Changes the server is slow to acknowledge do.
    act(() => set(state('connected', 2)));
    act(() => {
      vi.advanceTimersByTime(PENDING_DELAY_MS);
    });
    expect(pill).toHaveTextContent('Syncing…');
    act(() => set(state('connected', 0)));
    expect(pill).toHaveTextContent('All changes synced');
  });
});

describe('dev token getter', () => {
  it('maps the WebSocket URL to the HTTP endpoint', () => {
    expect(httpUrlFor('ws://localhost:1234')).toBe('http://localhost:1234');
    expect(httpUrlFor('wss://sync.example.com/')).toBe('https://sync.example.com');
  });

  it('asks once per workspace and reuses the token until a minute before it expires', async () => {
    let now = 1_000_000_000_000;
    const fetchImpl = vi.fn(() =>
      Promise.resolve(
        new Response(JSON.stringify({ token: fakeToken(Math.floor(now / 1000) + 900) })),
      ),
    );
    const getToken = devTokenGetter({
      syncUrl: 'ws://localhost:1234',
      userId: 'dev-1',
      fetchImpl,
      now: () => now,
    });
    await getToken('workspace-01');
    await getToken('workspace-01');
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(fetchImpl).toHaveBeenCalledWith('http://localhost:1234/dev/token', expect.anything());
    now += 860_000; // within a minute of expiry
    await getToken('workspace-01');
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    await getToken('workspace-02');
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });

  it('fails loudly when the server refuses', async () => {
    const getToken = devTokenGetter({
      syncUrl: 'ws://localhost:1234',
      userId: 'dev-1',
      fetchImpl: () => Promise.resolve(new Response('{}', { status: 404 })),
    });
    await expect(getToken('workspace-01')).rejects.toThrow('refused a token (404)');
  });

  it('keeps one stable user id per browser', () => {
    localStorage.removeItem(LOCAL_USER_KEY);
    const first = localUserId();
    expect(first).toMatch(/^dev-/);
    expect(localUserId()).toBe(first);
  });
});

describe('LocalStore sync attach', () => {
  function controlled() {
    let load: () => void = () => undefined;
    const factory: PersistenceFactory = () => ({
      whenSynced: new Promise<void>((resolve) => {
        load = resolve;
      }),
      destroy: () => undefined,
    });
    return { factory, load: () => load() };
  }

  it('attaches once per open doc, after its stored state loads, and detaches on close', async () => {
    const p = controlled();
    const detach = vi.fn();
    const attach = vi.fn(() => detach);
    const store = createLocalStore(p.factory, { attach });
    const first = store.openDoc(NOTE);
    const second = store.openDoc(NOTE);
    expect(attach).not.toHaveBeenCalled();
    p.load();
    await first.whenSynced;
    expect(attach).toHaveBeenCalledTimes(1);
    expect(attach).toHaveBeenCalledWith(NOTE, first.doc);
    await first.destroy();
    expect(detach).not.toHaveBeenCalled();
    await second.destroy();
    expect(detach).toHaveBeenCalledTimes(1);
  });

  it('never attaches a doc that closed before its stored state loaded', async () => {
    const p = controlled();
    const attach = vi.fn(() => () => undefined);
    const store = createLocalStore(p.factory, { attach });
    const handle = store.openDoc(NOTE);
    await handle.destroy();
    p.load();
    await handle.whenSynced;
    expect(attach).not.toHaveBeenCalled();
  });
});

describe('sync client', () => {
  /** A client whose providers are fakes the test controls (no socket is opened). */
  function clientWithFakes() {
    const made: { options: ProviderOptions; unsyncedChanges: number; destroyed: boolean }[] = [];
    const client = createSyncClient({
      url: 'ws://localhost:1',
      getToken: () => Promise.resolve(''),
      identity: IDENTITY,
      createProvider: (_socket, options) => {
        const fake = { options, unsyncedChanges: 0, destroyed: false };
        made.push(fake);
        return {
          attach: () => undefined,
          destroy: () => {
            fake.destroyed = true;
          },
          setAwarenessField: () => undefined,
          awareness: null,
          get unsyncedChanges() {
            return fake.unsyncedChanges;
          },
        };
      },
    });
    /** Sets a provider's count and fires its event, as Hocuspocus does. */
    const setUnsynced = (index: number, n: number) => {
      const fake = made[index];
      if (fake === undefined) throw new Error(`no provider ${String(index)}`);
      fake.unsyncedChanges = n;
      fake.options.onUnsyncedChanges();
    };
    return { client, made, setUnsynced };
  }

  it('refuses a name that is not a syncable doc name', () => {
    const client = createSyncClient({
      url: 'ws://localhost:1',
      getToken: () => Promise.resolve(''),
      identity: IDENTITY,
    });
    expect(client.awareness.get('ws/workspace-01/note/note-0001')).toBeNull();
    expect(() => client.attach('not-a-doc', {} as never)).toThrow('not a syncable doc name');
    expect(client.status.getSnapshot()).toEqual({ connection: 'disconnected', unsynced: 0 });
    client.destroy();
  });

  it('sums the unsynced changes of the open docs and notifies on each change', () => {
    const { client, made, setUnsynced } = clientWithFakes();
    const listener = vi.fn();
    client.status.subscribe(listener);
    const other = 'ws/workspace-01/note/note-0002';
    const detachNote = client.attach(NOTE, new Y.Doc());
    client.attach(other, new Y.Doc());
    expect(made.map((fake) => fake.options.name)).toEqual([NOTE, other]);

    setUnsynced(0, 3);
    setUnsynced(1, 2);
    expect(client.status.getSnapshot().unsynced).toBe(5);
    expect(listener).toHaveBeenCalledTimes(2);

    // An unchanged state keeps the same snapshot (useSyncExternalStore needs that) and is silent.
    const before = client.status.getSnapshot();
    setUnsynced(1, 2);
    expect(client.status.getSnapshot()).toBe(before);
    expect(listener).toHaveBeenCalledTimes(2);

    // A closed doc stops counting.
    detachNote();
    expect(made[0]?.destroyed).toBe(true);
    expect(client.status.getSnapshot()).toEqual({ connection: 'disconnected', unsynced: 2 });
    setUnsynced(1, 0);
    expect(client.status.getSnapshot().unsynced).toBe(0);
    client.destroy();
  });

  it('reconnects at once when the browser comes back online, until destroyed (D45)', () => {
    // No real connection: the shared socket's connect() is replaced, constructor call included.
    const connect = vi
      .spyOn(HocuspocusProviderWebsocket.prototype, 'connect')
      .mockResolvedValue(undefined);
    const client = createSyncClient({
      url: 'ws://localhost:1',
      getToken: () => Promise.resolve(''),
      identity: IDENTITY,
      createProvider: (socket) => {
        socket(); // opens the shared socket, as the real provider does
        return {
          attach: () => undefined,
          destroy: () => undefined,
          setAwarenessField: () => undefined,
          awareness: null,
          unsyncedChanges: 0,
        };
      },
    });
    window.dispatchEvent(new Event('online'));
    const beforeSocket = connect.mock.calls.length;
    expect(beforeSocket).toBe(0); // no socket yet: nothing to reconnect

    client.attach(NOTE, new Y.Doc());
    const opened = connect.mock.calls.length;
    window.dispatchEvent(new Event('online'));
    expect(connect).toHaveBeenCalledTimes(opened + 1);

    client.destroy();
    window.dispatchEvent(new Event('online'));
    expect(connect).toHaveBeenCalledTimes(opened + 1);
  });
});
