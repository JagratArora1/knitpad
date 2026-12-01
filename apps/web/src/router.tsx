import { isValidId } from '@knitpad/shared';
import {
  createRootRouteWithContext,
  createRoute,
  createRouter,
  notFound,
  type RouterHistory,
} from '@tanstack/react-router';
import { NotePage } from './features/editor/note-page.tsx';
import { ensureDefaultWorkspaceId } from './features/workspace/default-workspace.ts';
import { WorkspaceHome, WorkspaceLayout } from './features/workspace/workspace-layout.tsx';
import {
  durablePersistence,
  PERSISTENT_HEALTH,
  type StorageHealth,
} from './lib/local-store/durable-persistence.ts';
import { createLocalStore, type LocalStore } from './lib/local-store/index.ts';
import { devTokenGetter, localUserId } from './lib/sync/dev-token.ts';
import { localIdentity } from './lib/sync/identity.ts';
import { createSyncClient, type SyncClient } from './lib/sync/sync-client.ts';
import { HomePage } from './routes/home.tsx';
import { NotFoundPage } from './routes/not-found.tsx';
import { RootLayout } from './routes/root-layout.tsx';

/**
 * Code-based route tree (see docs/DECISIONS.md):
 *   /                          start page; creates this device's default workspace (M1)
 *   /w/$workspaceId            workspace: notes sidebar (M1)
 *   /w/$workspaceId/n/$docId   note editor (M1)
 *   /w/$workspaceId/b/$docId   kanban board (M4)
 *   /s/$token                  share-link redemption (M4)
 */
export interface RouterContext {
  localStore: LocalStore;
  /** Whether docs are kept in IndexedDB or, after a failure, only in memory. */
  storageHealth: StorageHealth;
  /** The sync client, or null when the app runs local-only (no VITE_SYNC_URL). */
  sync: SyncClient | null;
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
  component: NotePage,
});

const routeTree = rootRoute.addChildren([
  homeRoute,
  workspaceRoute.addChildren([workspaceIndexRoute, noteRoute]),
]);

/** A doc closed this recently is reused if reopened (StrictMode, quick switches between notes). */
export const CLOSE_DELAY_MS = 2000;

export interface AppRouterOptions {
  history?: RouterHistory;
  localStore?: LocalStore;
  storageHealth?: StorageHealth;
  sync?: SyncClient | null;
  /** The sync server's WebSocket URL; default `VITE_SYNC_URL` (unset: local-only). */
  syncUrl?: string;
}

export function createAppRouter(options: AppRouterOptions = {}) {
  let context: RouterContext;
  if (options.localStore === undefined) {
    const durable = durablePersistence();
    const syncUrl = options.syncUrl ?? import.meta.env.VITE_SYNC_URL;
    const sync =
      syncUrl === undefined || syncUrl === ''
        ? null
        : createSyncClient({
            url: syncUrl,
            getToken: devTokenGetter({ syncUrl, userId: localUserId() }),
            identity: localIdentity(),
          });
    context = {
      localStore: createLocalStore(durable.factory, {
        closeDelayMs: CLOSE_DELAY_MS,
        ...(sync === null ? {} : { attach: sync.attach }),
      }),
      storageHealth: durable.health,
      sync,
    };
  } else {
    context = {
      localStore: options.localStore,
      storageHealth: options.storageHealth ?? PERSISTENT_HEALTH,
      sync: options.sync ?? null,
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
