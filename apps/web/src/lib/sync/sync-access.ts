import type { AccountStore } from '../account/account-store.ts';
import { devTokenGetter } from './dev-token.ts';
import { accountIdentity, type Identity } from './identity.ts';

/**
 * Who may sync what (M4, D48): which workspaces' docs sync now, the token to present, and the
 * identity others see. The sync client reconciles its providers whenever this changes, so signing
 * in, publishing a workspace or signing out starts or stops sync without a reload.
 */
export interface SyncAccess {
  readonly subscribe: (listener: () => void) => () => void;
  /** Whether docs in this workspace sync now. */
  readonly canSync: (workspaceId: string) => boolean;
  readonly getToken: (workspaceId: string) => Promise<string>;
  /** The presence identity; the same object until it changes. */
  readonly identity: () => Identity;
}

/**
 * The real rules: signed in, a workspace syncs if the account is a member of it on the server
 * (published by its owner). Everything else stays on this device.
 */
export function accountAccess(account: AccountStore, guest: Identity): SyncAccess {
  let memo: { key: string; identity: Identity } | null = null;
  return {
    subscribe: account.subscribe,
    canSync: (workspaceId) => {
      const state = account.getSnapshot();
      return state.status === 'signed-in' && state.workspaces.has(workspaceId);
    },
    getToken: () => account.connectToken(),
    identity: () => {
      const user = account.getSnapshot().user;
      if (user === null) return guest;
      const key = `${user.id}\n${user.name}`;
      if (memo?.key !== key) memo = { key, identity: accountIdentity(user) };
      return memo.identity;
    },
  };
}

/**
 * End-to-end builds only (D44, D48): every workspace syncs with grant tokens from the server's
 * `/dev/token`, as before accounts, so the sync and convergence specs test sync rather than
 * sign-in. The server honours these tokens only with DEV_AUTH, which production refuses.
 */
export function devAccess(options: {
  syncUrl: string;
  userId: string;
  identity: Identity;
  fetchImpl?: typeof fetch;
}): SyncAccess {
  const getToken = devTokenGetter(options);
  return {
    subscribe: () => () => undefined,
    canSync: () => true,
    getToken,
    identity: () => options.identity,
  };
}
