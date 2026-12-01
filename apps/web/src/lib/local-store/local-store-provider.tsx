import type { ReactNode } from 'react';
import type { LocalStore } from './local-store.ts';
import { LocalStoreContext } from './local-store-context.ts';

/** Makes one LocalStore available to every `useYDoc` below it (the app creates one at startup). */
export function LocalStoreProvider({
  store,
  children,
}: {
  store: LocalStore;
  children: ReactNode;
}): ReactNode {
  return <LocalStoreContext value={store}>{children}</LocalStoreContext>;
}
