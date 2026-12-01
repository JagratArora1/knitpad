import { Link, Outlet, useRouteContext } from '@tanstack/react-router';
import { OnlineStatus } from '../features/pwa/online-status.tsx';
import { StorageWarning } from '../features/pwa/storage-warning.tsx';
import { LocalStoreProvider } from '../lib/local-store/index.ts';

export function RootLayout() {
  const { localStore, storageHealth } = useRouteContext({ from: '__root__' });
  return (
    <LocalStoreProvider store={localStore}>
      <div className="min-h-dvh bg-stone-50 text-stone-900 dark:bg-stone-950 dark:text-stone-100">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:rounded focus:bg-amber-300 focus:px-3 focus:py-2 focus:text-stone-950"
        >
          Skip to content
        </a>
        <header className="border-b border-stone-200 dark:border-stone-800">
          <div className="mx-auto flex max-w-5xl items-center gap-4 px-4 py-3">
            <nav aria-label="Primary">
              <Link to="/" className="font-semibold tracking-tight">
                knitpad
              </Link>
            </nav>
            <OnlineStatus />
          </div>
        </header>
        <StorageWarning health={storageHealth} />
        <main id="main" className="mx-auto max-w-5xl px-4 py-10">
          <Outlet />
        </main>
      </div>
    </LocalStoreProvider>
  );
}
