import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider } from '@tanstack/react-router';
import { ServiceWorkerUpdates } from './features/pwa/service-worker-updates.tsx';
import { createAppRouter } from './router.tsx';
import './styles.css';

const container = document.getElementById('root');
if (!container) throw new Error('missing #root element in index.html');

// Playwright's builds only (KNITPAD_TEST_HOOK=1, D44): `__KNITPAD_TEST_HOOK__` is a constant
// `false` everywhere else, so the bundler drops both branches below from production builds.
// A spec can point this browser at a sync server of its own, which it can restart (D45).
const testSyncUrl = __KNITPAD_TEST_HOOK__ ? localStorage.getItem('knitpad:test-sync-url') : null;
const router = createAppRouter(testSyncUrl === null ? {} : { syncUrl: testSyncUrl });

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
