import { useRouteContext } from '@tanstack/react-router';
import { useSyncExternalStore } from 'react';
import type { AccountState, AccountStore } from '../../lib/account/account-store.ts';

const NO_ACCOUNT = {
  subscribe: () => () => undefined,
  getSnapshot: (): AccountState | null => null,
};

/**
 * The account and its live state, or nulls when the app has no sync server (local-only builds,
 * where accounts don't exist).
 */
export function useAccount(): { account: AccountStore | null; state: AccountState | null } {
  const { account } = useRouteContext({ from: '__root__' });
  const source = account ?? NO_ACCOUNT;
  const state = useSyncExternalStore(source.subscribe, source.getSnapshot, source.getSnapshot);
  return { account, state };
}

/** Where to go after signing in: a path in this app, else the start page. */
export function safeNext(next: string | undefined): string {
  return next !== undefined && /^\/(?![/\\])/.test(next) ? next : '/';
}
