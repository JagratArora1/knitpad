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
import { createLocalStore, type LocalStore } from './lib/local-store/index.ts';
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

export function createAppRouter(
  options: { history?: RouterHistory; localStore?: LocalStore } = {},
) {
  return createRouter({
    routeTree,
    context: {
      localStore:
        options.localStore ?? createLocalStore(undefined, { closeDelayMs: CLOSE_DELAY_MS }),
    },
    ...(options.history ? { history: options.history } : {}),
  });
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof createAppRouter>;
  }
}
