import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { OnlineStatus } from '../../features/pwa/online-status.tsx';
import { statusLabel } from '../../features/pwa/status-label.ts';
import { createLocalStore, type PersistenceFactory } from '../local-store/local-store.ts';
import { devTokenGetter, httpUrlFor, localUserId, LOCAL_USER_KEY } from './dev-token.ts';
import { createSyncClient, type SyncStatusSource } from './sync-client.ts';

const NOTE = 'ws/workspace-01/note/note-0001';

/** An unsigned JWT-shaped token with the given expiry (seconds since epoch). */
function fakeToken(exp: number): string {
  const part = (value: object) => btoa(JSON.stringify(value)).replace(/=+$/, '');
  return `${part({ alg: 'HS256' })}.${part({ exp })}.signature`;
}

function fixedSource(status: 'connecting' | 'connected' | 'disconnected'): SyncStatusSource {
  return { subscribe: () => () => undefined, getSnapshot: () => status };
}

describe('status pill', () => {
  it('describes local-only, synced, connecting, reconnecting and offline', () => {
    expect(statusLabel(true, null).text).toBe('Online');
    expect(statusLabel(true, 'connected').text).toBe('Synced');
    expect(statusLabel(true, 'connecting').text).toBe('Connecting…');
    expect(statusLabel(true, 'disconnected').text).toBe('Reconnecting…');
    expect(statusLabel(false, 'connected').text).toBe('Offline: changes are saved on this device');
  });

  it('shows the sync state when sync is on', () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    render(<OnlineStatus sync={fixedSource('connected')} />);
    expect(screen.getByRole('status')).toHaveTextContent('Synced');
    vi.restoreAllMocks();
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
  it('refuses a name that is not a syncable doc name', () => {
    const client = createSyncClient({
      url: 'ws://localhost:1',
      getToken: () => Promise.resolve(''),
      identity: { id: 'dev-1', name: 'Jade Heron', color: '#047857' },
    });
    expect(client.awareness.get('ws/workspace-01/note/note-0001')).toBeNull();
    expect(() => client.attach('not-a-doc', {} as never)).toThrow('not a syncable doc name');
    expect(client.status.getSnapshot()).toBe('disconnected');
    client.destroy();
  });
});
