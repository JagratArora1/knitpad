import { afterEach, describe, expect, it, vi } from 'vitest';
import { accountAccess } from '../sync/sync-access.ts';
import {
  AccountApiError,
  createAccountApi,
  parseSession,
  type AccountApi,
  type SessionInfo,
} from './account-api.ts';
import { ACCOUNT_CACHE_KEY, createAccountStore } from './account-store.ts';

const ADA = { id: 'user-ada', email: 'ada@example.test', name: 'Ada' };
const GUEST = { id: 'dev-1', name: 'Jade Heron', color: '#047857' };

function session(overrides: Partial<SessionInfo> = {}): SessionInfo {
  return {
    user: ADA,
    workspaces: [{ id: 'workspace-01', role: 'owner' }],
    providers: { google: true },
    ...overrides,
  };
}

/** An API whose answers the test sets; every method is a mock. */
function fakeApi(initial: SessionInfo = session()) {
  let current: SessionInfo | Error = initial;
  const api = {
    session: vi.fn(() =>
      current instanceof Error ? Promise.reject(current) : Promise.resolve(current),
    ),
    signUp: vi.fn(() => Promise.resolve()),
    verifyEmail: vi.fn(() => Promise.resolve(ADA)),
    signIn: vi.fn(() => Promise.resolve(ADA)),
    signOut: vi.fn(() => Promise.resolve()),
    deleteAccount: vi.fn((_confirmEmail: string) => Promise.resolve()),
    requestPasswordReset: vi.fn(() => Promise.resolve()),
    resetPassword: vi.fn(() => Promise.resolve(ADA)),
    connectToken: vi.fn(() => Promise.resolve({ token: 'jwt-1', expiresAt: 1_000_000 })),
    publishWorkspace: vi.fn((id: string) => Promise.resolve({ id, role: 'owner' as const })),
    googleStartUrl: (next: string) => `http://sync.test/auth/google/start?next=${next}`,
    createShareLink: vi.fn((_workspaceId: string, input: { permission: 'view' | 'edit' }) =>
      Promise.resolve({
        link: { id: 'share-0001', permission: input.permission, createdAt: 1, expiresAt: null },
        url: 'http://app.test/s/token',
      }),
    ),
    listShareLinks: vi.fn((_workspaceId: string) =>
      Promise.resolve<
        { id: string; permission: 'view' | 'edit'; createdAt: number; expiresAt: number | null }[]
      >([]),
    ),
    revokeShareLink: vi.fn((_workspaceId: string, _shareId: string) => Promise.resolve()),
    redeemShareLink: vi.fn((_token: string) =>
      Promise.resolve({
        token: 't',
        expiresAt: 1,
        workspaceId: 'workspace-01',
        role: 'viewer' as const,
      }),
    ),
  } satisfies AccountApi;
  return { api, answer: (next: SessionInfo | Error) => (current = next) };
}

afterEach(() => {
  localStorage.clear();
  vi.unstubAllGlobals();
});

describe('account API', () => {
  it('sends the session cookie and JSON, and reads error codes', async () => {
    const fetchImpl = vi.fn((_url: string, _init?: RequestInit) =>
      Promise.resolve(new Response('{"error":"invalid_credentials"}', { status: 401 })),
    );
    const api = createAccountApi('http://sync.test', fetchImpl as unknown as typeof fetch);
    const failure = await api.signIn({ email: 'a@b.test', password: 'x' }).catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(AccountApiError);
    expect(failure).toMatchObject({ status: 401, code: 'invalid_credentials' });
    const [url, init] = fetchImpl.mock.calls[0] ?? [];
    expect(url).toBe('http://sync.test/auth/sign-in');
    expect(init).toMatchObject({ method: 'POST', credentials: 'include' });
    expect(new Headers(init?.headers).get('content-type')).toBe('application/json');
  });

  it('reports an unreachable server as `network`', async () => {
    const api = createAccountApi('http://sync.test', () =>
      Promise.reject(new TypeError('Failed to fetch')),
    );
    await expect(api.session()).rejects.toMatchObject({ code: 'network', status: 0 });
  });

  it('drops malformed memberships and users from a session', () => {
    expect(
      parseSession({
        user: { id: 'u', email: 'e', name: 'n'.repeat(200) },
        workspaces: [
          { id: 'workspace-01', role: 'owner' },
          { id: '../x', role: 'owner' },
          { id: 'workspace-02', role: 'admin' },
          null,
        ],
        providers: { google: 'yes' },
      }),
    ).toEqual({
      user: { id: 'u', email: 'e', name: 'n'.repeat(80) },
      workspaces: [{ id: 'workspace-01', role: 'owner' }],
      providers: { google: false },
    });
    expect(parseSession({ user: { id: 1 } }).user).toBeNull();
  });
});

describe('account store', () => {
  it('starts from this device’s copy, then takes the server’s answer and keeps it', async () => {
    localStorage.setItem(ACCOUNT_CACHE_KEY, JSON.stringify(session()));
    const { api } = fakeApi(session({ workspaces: [] }));
    const store = createAccountStore({ api });
    // Before the server answers: the cached account, marked as possibly stale.
    expect(store.getSnapshot()).toMatchObject({ status: 'signed-in', offline: true });
    expect(store.getSnapshot().workspaces.get('workspace-01')).toBe('owner');
    await store.refresh();
    expect(store.getSnapshot()).toMatchObject({ status: 'signed-in', offline: false });
    expect(store.getSnapshot().workspaces.size).toBe(0);
    expect(JSON.parse(localStorage.getItem(ACCOUNT_CACHE_KEY) ?? '{}')).toMatchObject({
      workspaces: [],
    });
    store.destroy();
  });

  it('keeps the last known state when the server can’t be reached', async () => {
    const { api, answer } = fakeApi();
    const store = createAccountStore({ api });
    expect(store.getSnapshot().status).toBe('unknown');
    await store.refresh();
    answer(new AccountApiError(0, 'network'));
    await store.refresh();
    expect(store.getSnapshot()).toMatchObject({ status: 'signed-in', offline: true });
    expect(store.getSnapshot().user).toEqual(ADA);
    store.destroy();
  });

  it('refreshes when the browser comes back online', async () => {
    const { api } = fakeApi();
    const store = createAccountStore({ api });
    window.dispatchEvent(new Event('online'));
    await vi.waitFor(() => expect(store.getSnapshot().status).toBe('signed-in'));
    store.destroy();
  });

  it('forgets the account here when the server says nobody is signed in', async () => {
    localStorage.setItem(ACCOUNT_CACHE_KEY, JSON.stringify(session()));
    const { api } = fakeApi(session({ user: null, workspaces: [] }));
    const store = createAccountStore({ api });
    await store.refresh();
    expect(store.getSnapshot()).toMatchObject({ status: 'signed-out', user: null });
    expect(localStorage.getItem(ACCOUNT_CACHE_KEY)).toBeNull();
    store.destroy();
  });

  it('signs in, then loads the account’s workspaces', async () => {
    const { api, answer } = fakeApi(session({ user: null, workspaces: [] }));
    const store = createAccountStore({ api });
    await store.refresh();
    answer(session());
    await store.signIn({ email: 'ada@example.test', password: 'pw' });
    expect(api.signIn).toHaveBeenCalledWith({ email: 'ada@example.test', password: 'pw' });
    expect(store.getSnapshot().status).toBe('signed-in');
    expect(store.getSnapshot().workspaces.has('workspace-01')).toBe(true);
    store.destroy();
  });

  it('publishes a workspace into the live state and this device’s copy', async () => {
    const { api } = fakeApi(session({ workspaces: [] }));
    const store = createAccountStore({ api });
    await store.refresh();
    const listener = vi.fn();
    store.subscribe(listener);
    await store.publishWorkspace('workspace-09');
    expect(store.getSnapshot().workspaces.get('workspace-09')).toBe('owner');
    expect(listener).toHaveBeenCalled();
    expect(localStorage.getItem(ACCOUNT_CACHE_KEY)).toContain('workspace-09');
    store.destroy();
  });

  it('reuses a connect token until a minute before it expires', async () => {
    let now = 0;
    const { api } = fakeApi();
    const store = createAccountStore({ api, now: () => now });
    await store.refresh();
    expect(await store.connectToken()).toBe('jwt-1');
    expect(await store.connectToken()).toBe('jwt-1');
    expect(api.connectToken).toHaveBeenCalledTimes(1);
    now = 1_000_000 - 60_000;
    await store.connectToken();
    expect(api.connectToken).toHaveBeenCalledTimes(2);
    store.destroy();
  });

  it('signs out here when the server no longer knows the session', async () => {
    const { api } = fakeApi();
    api.connectToken.mockRejectedValueOnce(new AccountApiError(401, 'signed_out'));
    const store = createAccountStore({ api });
    await store.refresh();
    await expect(store.connectToken()).rejects.toMatchObject({ status: 401 });
    expect(store.getSnapshot().status).toBe('signed-out');
    store.destroy();
  });

  it('signs out only when the server confirms it', async () => {
    const { api } = fakeApi();
    const store = createAccountStore({ api });
    await store.refresh();
    api.signOut.mockRejectedValueOnce(new AccountApiError(0, 'network'));
    await expect(store.signOut()).rejects.toMatchObject({ code: 'network' });
    expect(store.getSnapshot().status).toBe('signed-in');
    await store.signOut();
    expect(store.getSnapshot()).toMatchObject({ status: 'signed-out', user: null });
    expect(store.getSnapshot().workspaces.size).toBe(0);
    store.destroy();
  });
});

describe('account sync access', () => {
  it('syncs the account’s workspaces only while signed in, as the account', async () => {
    const { api, answer } = fakeApi();
    const store = createAccountStore({ api });
    const access = accountAccess(store, GUEST);
    expect(access.canSync('workspace-01')).toBe(false);
    expect(access.identity()).toBe(GUEST);
    await store.refresh();
    expect(access.canSync('workspace-01')).toBe(true);
    expect(access.canSync('workspace-02')).toBe(false);
    const identity = access.identity();
    expect(identity).toMatchObject({ id: ADA.id, name: 'Ada' });
    expect(access.identity()).toBe(identity);
    expect(await access.getToken('workspace-01')).toBe('jwt-1');
    answer(session({ user: null, workspaces: [] }));
    await store.refresh();
    expect(access.canSync('workspace-01')).toBe(false);
    expect(access.identity()).toBe(GUEST);
    store.destroy();
  });
});
