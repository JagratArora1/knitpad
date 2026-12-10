import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { render, screen } from '@testing-library/react';
import { beforeAll, describe, expect, it } from 'vitest';
import { createAppRouter } from '../router.tsx';
import { CONTACT_URL, PRIVACY_UPDATED } from './privacy.tsx';
import { preloadLazyRoutes } from '../test/lazy-routes.ts';

function renderAt(path: string) {
  const router = createAppRouter({ history: createMemoryHistory({ initialEntries: [path] }) });
  return render(<RouterProvider router={router} />);
}

beforeAll(preloadLazyRoutes);

describe('app shell', () => {
  it('renders the start page with a level-1 heading, a skip link and labelled navigation', async () => {
    renderAt('/');
    expect(await screen.findByRole('heading', { level: 1, name: 'knitpad' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Skip to content' })).toHaveAttribute('href', '#main');
    expect(screen.getByRole('navigation', { name: 'Primary' })).toBeInTheDocument();
  });

  it('says notes work offline and, with no sync server, that the build is local-only', async () => {
    renderAt('/');
    expect(await screen.findByText(/work online or offline\.$/)).toBeInTheDocument();
    expect(screen.getByText(/^This build has no sync server/)).toBeInTheDocument();
  });

  it('links every page to the privacy policy, which says what is stored and how to delete it', async () => {
    renderAt('/');
    expect(await screen.findByRole('contentinfo')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Privacy' })).toHaveAttribute('href', '/privacy');

    renderAt('/privacy');
    expect(await screen.findByRole('heading', { level: 1, name: 'Privacy' })).toBeInTheDocument();
    expect(screen.getByText(`Last updated ${PRIVACY_UPDATED}`)).toBeInTheDocument();
    for (const section of [
      'Where knitpad runs',
      'On your device',
      'If you create an account',
      'Sharing and editing together',
      'What knitpad doesn’t do',
      'Deleting your data',
      'Questions and changes',
    ]) {
      expect(screen.getByRole('region', { name: section })).toBeInTheDocument();
    }
    // Requests go through the portfolio's contact form; no email address appears on the page.
    for (const link of screen.getAllByRole('link', {
      name: 'the contact form on jagratarora.com',
    })) {
      expect(link).toHaveAttribute('href', CONTACT_URL);
    }
    expect(document.body.textContent).not.toMatch(/[\w.+-]+@[\w-]+\.[a-z]{2,}/i);
  });

  it('renders the not-found page for unknown routes', async () => {
    renderAt('/does-not-exist');
    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeInTheDocument();
  });
});
