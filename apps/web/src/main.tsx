import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider } from '@tanstack/react-router';
import { ServiceWorkerUpdates } from './features/pwa/service-worker-updates.tsx';
import { createAppRouter } from './router.tsx';
import './styles.css';

const container = document.getElementById('root');
if (!container) throw new Error('missing #root element in index.html');

const router = createAppRouter();

createRoot(container).render(
  <StrictMode>
    <RouterProvider router={router} />
    <ServiceWorkerUpdates />
  </StrictMode>,
);
