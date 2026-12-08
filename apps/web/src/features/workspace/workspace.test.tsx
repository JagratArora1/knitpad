import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode } from 'react';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createLocalStore } from '../../lib/local-store/index.ts';
import { memoryPersistence } from '../../lib/local-store/memory-persistence.ts';
import { createAppRouter } from '../../router.tsx';
import { DEFAULT_WORKSPACE_KEY } from './default-workspace.ts';
import { preloadLazyRoutes } from '../../test/lazy-routes.ts';

const WORKSPACE = 'workspace-test-01';

/** Renders the app at `path` on in-memory storage; pass the same `data` map to simulate a reload. */
function renderApp(path: string, data: Map<string, Uint8Array[]> = new Map()) {
  const router = createAppRouter({
    history: createMemoryHistory({ initialEntries: [path] }),
    localStore: createLocalStore(memoryPersistence(data)),
  });
  render(
    <StrictMode>
      <RouterProvider router={router} />
    </StrictMode>,
  );
  return { router, data };
}

beforeEach(() => {
  localStorage.clear();
});

beforeAll(preloadLazyRoutes);

describe('start page', () => {
  it('creates a default workspace once and links to it', async () => {
    renderApp('/');
    const link = await screen.findByRole('link', { name: 'Open my notes' });
    const saved = localStorage.getItem(DEFAULT_WORKSPACE_KEY);
    expect(saved).toMatch(/^[A-Za-z0-9_-]{21}$/);
    expect(link).toHaveAttribute('href', `/w/${saved ?? ''}`);
  });

  it('keeps the same default workspace on the next visit', async () => {
    localStorage.setItem(DEFAULT_WORKSPACE_KEY, WORKSPACE);
    renderApp('/');
    expect(await screen.findByRole('link', { name: 'Open my notes' })).toHaveAttribute(
      'href',
      `/w/${WORKSPACE}`,
    );
  });
});

describe('workspace', () => {
  it('starts empty, then creates a note, opens it and lists it as the current page', async () => {
    const user = userEvent.setup();
    const { router } = renderApp(`/w/${WORKSPACE}`);
    expect(await screen.findByRole('heading', { level: 1, name: 'Your notes' })).toBeVisible();
    expect(await screen.findByText('No notes yet.')).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'New note' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Untitled' })).toBeVisible();
    expect(router.state.location.pathname).toMatch(
      new RegExp(`^/w/${WORKSPACE}/n/[A-Za-z0-9_-]{21}$`),
    );
    const notes = screen.getByRole('navigation', { name: 'Notes' });
    const link = within(notes).getByRole('link', { name: 'Untitled' });
    expect(link).toHaveAttribute('aria-current', 'page');
  });

  it('creates a note with the keyboard alone', async () => {
    const user = userEvent.setup();
    renderApp(`/w/${WORKSPACE}`);
    const button = await screen.findByRole('button', { name: 'New note' });
    await waitFor(() => expect(button).toBeEnabled());
    while (document.activeElement !== button) await user.tab();
    await user.keyboard('{Enter}');
    expect(await screen.findByRole('heading', { level: 1, name: 'Untitled' })).toBeVisible();
  });

  it('still lists the notes after a reload', async () => {
    const user = userEvent.setup();
    const first = renderApp(`/w/${WORKSPACE}`);
    await user.click(await screen.findByRole('button', { name: 'New note' }));
    await screen.findByRole('heading', { level: 1, name: 'Untitled' });
    document.body.innerHTML = '';

    renderApp(`/w/${WORKSPACE}`, first.data);
    const notes = await screen.findByRole('navigation', { name: 'Notes' });
    expect(within(notes).getAllByRole('link')).toHaveLength(1);
  });

  it('shows the not-found page for a malformed workspace id', async () => {
    renderApp('/w/bad');
    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeVisible();
  });

  it('says so when a note id is not in the workspace', async () => {
    renderApp(`/w/${WORKSPACE}/n/missing-note-0001`);
    expect(await screen.findByRole('heading', { level: 1, name: 'Note not found' })).toBeVisible();
  });
});
