import { createContext, useContext } from 'react';
import type { SearchSession } from './search-session.ts';

/** The workspace's search session (M6, D58); `SearchProvider` (search-provider.tsx) supplies it. */
export const SearchContext = createContext<SearchSession | null>(null);

/** The workspace's search session, or null outside a workspace (or before its index doc opens). */
export function useSearchSession(): SearchSession | null {
  return useContext(SearchContext);
}
