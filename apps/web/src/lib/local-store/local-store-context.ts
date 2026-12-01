import { createContext, useContext } from 'react';
import type { LocalStore } from './local-store.ts';

export const LocalStoreContext = createContext<LocalStore | null>(null);

/** The app's LocalStore, provided by `<LocalStoreProvider>`. */
export function useLocalStore(): LocalStore {
  const store = useContext(LocalStoreContext);
  if (store === null) throw new Error('useLocalStore needs a <LocalStoreProvider> above it');
  return store;
}
