import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider } from '@tanstack/react-router';
import { ServiceWorkerUpdates } from './features/pwa/service-worker-updates.tsx';
import { createAppRouter } from './router.tsx';
import './styles.css';

const container = document.getElementById('root');
if (!container) throw new Error('missing #root element in index.html');

const router = createAppRouter();

// Playwright's builds only (KNITPAD_TEST_HOOK=1, D44): a constant `false` everywhere else, so the
// bundler drops this branch and the hook's module from production builds.
if (__KNITPAD_TEST_HOOK__) {
  void import('./lib/test-hook/knitpad-test-hook.ts').then(({ installTestHook }) => {
    const { localStore, sync } = router.options.context;
    installTestHook({ localStore, sync: sync?.status ?? null });
  });
}

createRoot(container).render(
  <StrictMode>
    <RouterProvider router={router} />
    <ServiceWorkerUpdates />
  </StrictMode>,
);
