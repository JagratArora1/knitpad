import { afterEach, describe, expect, it, vi } from 'vitest';
import { AccountApiError, type ShareGrantToken } from '../account/account-api.ts';
import { createAccountStore } from '../account/account-store.ts';
import { accountAccess } from '../sync/sync-access.ts';
import { createShareGrants, SHARES_KEY } from './share-grants.ts';

const LINK = 'L'.repeat(43);
const GUEST = { id: 'dev-1', name: 'Jade Heron', color: '#047857' };

function grant(overrides: Partial<ShareGrantToken> = {}): ShareGrantToken {
  return {
    token: 'jwt-1',
    expiresAt: 1_000_000,
    workspaceId: 'workspace-01',
    role: 'viewer',
    ...overrides,
  };
}

afterEach(() => {
  localStorage.clear();
});

describe('share grants', () => {
  it('remembers a redeemed link for its workspace, on this device', async () => {
    const api = { redeemShareLink: vi.fn(() => Promise.resolve(grant())) };
    const shares = createShareGrants({ api });
    const listener = vi.fn();
    shares.subscribe(listener);
    expect(await shares.redeem(LINK)).toEqual({ workspaceId: 'workspace-01', role: 'viewer' });
    expect(shares.getSnapshot().live.get('workspace-01')).toBe('viewer');
    expect(listener).toHaveBeenCalled();
    expect(JSON.parse(localStorage.getItem(SHARES_KEY) ?? '[]')).toEqual([
      { workspaceId: 'workspace-01', role: 'viewer', link: LINK },
    ]);
    // A later visit starts from what this device remembered, dropping malformed entries.
    localStorage.setItem(
      SHARES_KEY,
      JSON.stringify([
        { workspaceId: 'workspace-01', role: 'editor', link: LINK },
        { workspaceId: '../x', role: 'viewer', link: LINK },
        { workspaceId: 'workspace-02', role: 'admin', link: LINK },
      ]),
    );
    expect([...createShareGrants({ api }).getSnapshot().live]).toEqual([
      ['workspace-01', 'editor'],
    ]);
  });

  it('reuses a connect token until it nears expiry, then trades the link again', async () => {
    let now = 0;
    const api = {
      redeemShareLink: vi.fn(() => Promise.resolve(grant({ token: `jwt-${String(now)}` }))),
    };
    const shares = createShareGrants({ api, now: () => now });
    await shares.redeem(LINK);
    expect(await shares.connectToken('workspace-01')).toBe('jwt-0');
    expect(api.redeemShareLink).toHaveBeenCalledTimes(1);
    now = 1_000_000 - 60_000;
    expect(await shares.connectToken('workspace-01')).toBe(`jwt-${String(now)}`);
    await expect(shares.connectToken('workspace-99')).rejects.toMatchObject({ code: 'no_grant' });
  });

  it('ends a grant whose link no longer works, but keeps it while offline', async () => {
    const api = { redeemShareLink: vi.fn(() => Promise.resolve(grant())) };
    const shares = createShareGrants({ api });
    await shares.redeem(LINK);
    api.redeemShareLink.mockRejectedValueOnce(new AccountApiError(0, 'network'));
    await shares.recheck('workspace-01');
    expect(shares.getSnapshot().live.has('workspace-01')).toBe(true);
    api.redeemShareLink.mockRejectedValueOnce(new AccountApiError(400, 'invalid_link'));
    await shares.recheck('workspace-01');
    expect(shares.getSnapshot().live.has('workspace-01')).toBe(false);
    expect(shares.getSnapshot().ended.has('workspace-01')).toBe(true);
    await expect(shares.connectToken('workspace-01')).rejects.toMatchObject({ code: 'no_grant' });
    // The dead link itself is not kept.
    expect(JSON.parse(localStorage.getItem(SHARES_KEY) ?? '[]')).toEqual([
      { workspaceId: 'workspace-01', role: 'viewer', link: '', ended: true },
    ]);
    // A new link to the same workspace starts it again; forgetting drops it.
    await shares.redeem('N'.repeat(43));
    expect(shares.getSnapshot().live.has('workspace-01')).toBe(true);
    expect(shares.getSnapshot().ended.has('workspace-01')).toBe(false);
    shares.forget('workspace-01');
    expect(shares.getSnapshot().live.size + shares.getSnapshot().ended.size).toBe(0);
  });
});

describe('sync access with share grants', () => {
  it('syncs a shared workspace with the link’s token; membership wins; denial rechecks', async () => {
    const shares = createShareGrants({
      api: { redeemShareLink: vi.fn(() => Promise.resolve(grant({ token: 'share-jwt' }))) },
    });
    const accountApi = {
      session: vi.fn(() =>
        Promise.resolve({
          user: { id: 'u1', email: 'a@example.test', name: 'A' },
          workspaces: [{ id: 'workspace-02', role: 'owner' as const }],
          providers: { google: false },
        }),
      ),
      connectToken: vi.fn(() => Promise.resolve({ token: 'account-jwt', expiresAt: 9e15 })),
    };
    const account = createAccountStore({ api: accountApi as never, storage: null });
    await account.refresh();
    const access = accountAccess(account, GUEST, shares);
    const listener = vi.fn();
    access.subscribe(listener);

    expect(access.canSync('workspace-01')).toBe(false);
    await shares.redeem(LINK);
    expect(listener).toHaveBeenCalled();
    expect(access.canSync('workspace-01')).toBe(true);
    expect(await access.getToken('workspace-01')).toBe('share-jwt');
    expect(await access.getToken('workspace-02')).toBe('account-jwt');

    const recheck = vi.spyOn(shares, 'recheck');
    access.denied?.('workspace-01');
    expect(recheck).toHaveBeenCalledWith('workspace-01');
    access.denied?.('workspace-02');
    expect(accountApi.session).toHaveBeenCalledTimes(2);
    account.destroy();
  });
});
