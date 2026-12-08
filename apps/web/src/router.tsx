import { isValidId } from '@knitpad/shared';
import {
  createRootRouteWithContext,
  createRoute,
  createRouter,
  lazyRouteComponent,
  notFound,
  type RouterHistory,
} from '@tanstack/react-router';
import { ResetPasswordPage } from './features/account/reset-password-page.tsx';
import { SignInPage } from './features/account/sign-in-page.tsx';
import { SignUpPage } from './features/account/sign-up-page.tsx';
import { SharePage } from './features/share/share-page.tsx';
import { VerifyEmailPage } from './features/account/verify-email-page.tsx';
import { startEmbeddingWorker, type EmbeddingWorker } from './features/search/embedding-worker.ts';
import { ensureDefaultWorkspaceId } from './features/workspace/default-workspace.ts';
import { WorkspaceHome, WorkspaceLayout } from './features/workspace/workspace-layout.tsx';
import {
  durablePersistence,
  PERSISTENT_HEALTH,
  type StorageHealth,
} from './lib/local-store/durable-persistence.ts';
import { createAccountApi } from './lib/account/account-api.ts';
import { createAccountStore, type AccountStore } from './lib/account/account-store.ts';
import { createLocalStore, type LocalStore } from './lib/local-store/index.ts';
import { createShareGrants, type ShareGrants } from './lib/share/share-grants.ts';
import { httpUrlFor } from './lib/sync/dev-token.ts';
import { localIdentity } from './lib/sync/identity.ts';
import { accountAccess, type SyncAccess } from './lib/sync/sync-access.ts';
import { createSyncClient, type SyncClient } from './lib/sync/sync-client.ts';
import { HomePage } from './routes/home.tsx';
import { NotFoundPage } from './routes/not-found.tsx';
import { PrivacyPage } from './routes/privacy.tsx';
import { RootLayout } from './routes/root-layout.tsx';

/**
 * Code-based route tree (see docs/DECISIONS.md):
 *   /                          start page; creates this device's default workspace (M1)
 *   /w/$workspaceId            workspace: notes sidebar (M1)
 *   /w/$workspaceId/n/$docId   note editor (M1); `?block=N` opens it at a search result (M6)
 *   /sign-in, /sign-up         accounts (M4); /verify-email and /reset-password take emailed links
 *   /w/$workspaceId/b/$docId   kanban board (M4)
 *   /s/$token                  opens a share link (M4, D50)
 *
 * The note editor and the board load on first use, each in its own chunk (M7, D59): the app's
 * first load carries the shell, the start page and the workspace, not ProseMirror or drag and
 * drop. The service worker precaches every chunk, so a later visit, or one offline, loads them
 * from this device.
 */
export interface RouterContext {
  localStore: LocalStore;
  /** Whether docs are kept in IndexedDB or, after a failure, only in memory. */
  storageHealth: StorageHealth;
  /** The sync client, or null when the app runs local-only (no VITE_SYNC_URL). */
  sync: SyncClient | null;
  /** The account (M4), or null when there is no sync server to hold one. */
  account: AccountStore | null;
  /** Workspaces opened through share links on this device (M4, D50); null without a sync server. */
  shares: ShareGrants | null;
  /** Starts the app afresh (a full reload), e.g. after this device's data was cleared. */
  restart: () => void;
  /** Starts the search worker (M6, D58); tests pass a fake, as jsdom has no workers. */
  startSearchWorker: () => EmbeddingWorker;
}

/** Search params of the account pages: only strings, anything else dropped. */
function stringParams<K extends string>(keys: readonly K[]) {
  return (search: Record<string, unknown>): Partial<Record<K, string>> => {
    const out: Partial<Record<K, string>> = {};
    for (const key of keys) {
      const value = search[key];
      if (typeof value === 'string' && value.length <= 2048) out[key] = value;
    }
    return out;
  };
}

const rootRoute = createRootRouteWithContext<RouterContext>()({
  component: RootLayout,
  notFoundComponent: NotFoundPage,
});

const homeRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  loader: () => ({ workspaceId: ensureDefaultWorkspaceId() }),
  component: HomePage,
});

const workspaceRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/w/$workspaceId',
  beforeLoad: ({ params }) => {
    if (!isValidId(params.workspaceId)) throw notFound();
  },
  component: WorkspaceLayout,
});

const workspaceIndexRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: '/',
  component: WorkspaceHome,
});

const noteRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: 'n/$docId',
  beforeLoad: ({ params }) => {
    if (!isValidId(params.docId)) throw notFound();
  },
  // `?block=N` opens the note at its n-th text block: a search result (M6, D58).
  validateSearch: (search: Record<string, unknown>): { block?: number } => {
    const block = Number(search['block']);
    return Number.isSafeInteger(block) && block >= 0 ? { block } : {};
  },
  component: lazyRouteComponent(() => import('./features/editor/note-page.tsx'), 'NotePage'),
});

const signInRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/sign-in',
  validateSearch: stringParams(['next', 'error']),
  component: SignInPage,
});

const signUpRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/sign-up',
  validateSearch: stringParams(['next']),
  component: SignUpPage,
});

const verifyEmailRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/verify-email',
  validateSearch: stringParams(['token']),
  component: VerifyEmailPage,
});

const resetPasswordRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/reset-password',
  validateSearch: stringParams(['token']),
  component: ResetPasswordPage,
});

const boardRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: 'b/$docId',
  beforeLoad: ({ params }) => {
    if (!isValidId(params.docId)) throw notFound();
  },
  component: lazyRouteComponent(() => import('./features/board/board-page.tsx'), 'BoardPage'),
});

const privacyRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/privacy',
  component: PrivacyPage,
});

const shareRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/s/$token',
  beforeLoad: ({ params }) => {
    // A link token is 32 random bytes in base64url; anything else is not a link.
    if (!/^[A-Za-z0-9_-]{43}$/.test(params.token)) throw notFound();
  },
  component: SharePage,
});

const routeTree = rootRoute.addChildren([
  homeRoute,
  privacyRoute,
  shareRoute,
  signInRoute,
  signUpRoute,
  verifyEmailRoute,
  resetPasswordRoute,
  workspaceRoute.addChildren([workspaceIndexRoute, noteRoute, boardRoute]),
]);

/** A doc closed this recently is reused if reopened (StrictMode, quick switches between notes). */
export const CLOSE_DELAY_MS = 2000;

export interface AppRouterOptions {
  history?: RouterHistory;
  localStore?: LocalStore;
  storageHealth?: StorageHealth;
  sync?: SyncClient | null;
  account?: AccountStore | null;
  shares?: ShareGrants | null;
  restart?: () => void;
  /** The sync server's WebSocket URL; default `VITE_SYNC_URL` (unset: local-only). */
  syncUrl?: string;
  /**
   * End-to-end builds only (D48): replaces the account's sync rules, so specs about sync can sync
   * every workspace without signing in. main.tsx passes it only when the test hook is built in.
   */
  devAccess?: (syncUrl: string) => SyncAccess;
  startSearchWorker?: () => EmbeddingWorker;
}

export function createAppRouter(options: AppRouterOptions = {}) {
  let context: RouterContext;
  if (options.localStore === undefined) {
    const durable = durablePersistence();
    const syncUrl = options.syncUrl ?? import.meta.env.VITE_SYNC_URL;
    let sync: SyncClient | null = null;
    let account: AccountStore | null = null;
    let shares: ShareGrants | null = null;
    if (syncUrl !== undefined && syncUrl !== '') {
      const api = createAccountApi(httpUrlFor(syncUrl));
      account = createAccountStore({ api });
      shares = createShareGrants({ api });
      void account.refresh();
      const access =
        options.devAccess?.(syncUrl) ?? accountAccess(account, localIdentity(), shares);
      sync = createSyncClient({ url: syncUrl, access });
    }
    context = {
      localStore: createLocalStore(durable.factory, {
        closeDelayMs: CLOSE_DELAY_MS,
        ...(sync === null ? {} : { attach: sync.attach }),
      }),
      storageHealth: durable.health,
      sync,
      account,
      shares,
      restart: options.restart ?? (() => window.location.assign('/')),
      startSearchWorker: options.startSearchWorker ?? (() => startEmbeddingWorker()),
    };
  } else {
    context = {
      localStore: options.localStore,
      storageHealth: options.storageHealth ?? PERSISTENT_HEALTH,
      sync: options.sync ?? null,
      account: options.account ?? null,
      shares: options.shares ?? null,
      restart: options.restart ?? (() => window.location.assign('/')),
      startSearchWorker: options.startSearchWorker ?? (() => startEmbeddingWorker()),
    };
  }
  return createRouter({
    routeTree,
    context,
    // Route changes animate with the View Transitions API where the browser has it (D28); the CSS
    // in styles.css turns the animation off under prefers-reduced-motion.
    defaultViewTransition: true,
    ...(options.history ? { history: options.history } : {}),
  });
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof createAppRouter>;
  }
}
