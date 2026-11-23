import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { createAppRouter } from '../router.tsx';

function renderAt(path: string) {
  const router = createAppRouter({ history: createMemoryHistory({ initialEntries: [path] }) });
  return render(<RouterProvider router={router} />);
}

describe('app shell', () => {
  it('renders the start page with a level-1 heading, a skip link and labelled navigation', async () => {
    renderAt('/');
    expect(await screen.findByRole('heading', { level: 1, name: 'knitpad' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Skip to content' })).toHaveAttribute('href', '#main');
    expect(screen.getByRole('navigation', { name: 'Primary' })).toBeInTheDocument();
  });

  it('says the app is in development and that sync is not available yet', async () => {
    renderAt('/');
    expect(await screen.findByText(/^In development/)).toBeInTheDocument();
    expect(screen.getByText(/^Sync isn.t available yet\./)).toBeInTheDocument();
  });

  it('renders the not-found page for unknown routes', async () => {
    renderAt('/does-not-exist');
    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeInTheDocument();
  });
});
