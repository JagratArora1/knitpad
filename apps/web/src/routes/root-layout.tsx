import { Link, Outlet, useRouteContext } from '@tanstack/react-router';
import { LogoMark } from '../components/logo-mark.tsx';
import { AccountMenu } from '../features/account/account-menu.tsx';
import { OnlineStatus } from '../features/pwa/online-status.tsx';
import { StorageWarning } from '../features/pwa/storage-warning.tsx';
import { LocalStoreProvider } from '../lib/local-store/index.ts';

export function RootLayout() {
  const { localStore, storageHealth, sync } = useRouteContext({ from: '__root__' });
  return (
    <LocalStoreProvider store={localStore}>
      <div className="kp-backdrop min-h-dvh text-ink">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-xl focus:bg-accent focus:px-4 focus:py-2 focus:font-medium focus:text-on-accent focus:shadow-lift"
        >
          Skip to content
        </a>
        <header className="sticky top-0 z-30 border-b border-line/70 bg-canvas/75 backdrop-blur-xl">
          <div className="mx-auto flex h-14 max-w-6xl items-center gap-4 px-4 sm:px-6">
            <nav aria-label="Primary">
              <Link
                to="/"
                className="kp-press flex items-center gap-2.5 rounded-xl px-1.5 py-1 text-[15px] font-semibold tracking-tight hover:bg-surface/70"
              >
                <LogoMark />
                {/* Under 400 px the header also holds the sync pill and the account control: the
                    mark alone shows, and the name stays for screen readers. */}
                <span className="sr-only min-[400px]:not-sr-only">knitpad</span>
              </Link>
            </nav>
            <OnlineStatus sync={sync?.status ?? null} />
            <AccountMenu />
          </div>
        </header>
        <StorageWarning health={storageHealth} />
        <main id="main" className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-12">
          <Outlet />
        </main>
        <footer className="mx-auto max-w-6xl px-4 pb-8 text-sm text-muted sm:px-6">
          <Link
            to="/privacy"
            className="rounded-lg px-1.5 py-1 underline-offset-4 hover:text-ink hover:underline"
          >
            Privacy
          </Link>
        </footer>
      </div>
    </LocalStoreProvider>
  );
}
