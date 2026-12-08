import { addDocEntry } from '@knitpad/shared';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { Editor } from '@tiptap/core';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { LOCAL_ORIGIN } from '../../lib/crdt/origins.ts';
import { createLocalStore } from '../../lib/local-store/index.ts';
import { memoryPersistence } from '../../lib/local-store/memory-persistence.ts';
import { createAppRouter } from '../../router.tsx';
import { noteExtensions } from '../editor/extensions.ts';
import { noteDocName, workspaceDocName } from '../workspace/default-workspace.ts';
import { fakeSearchWorker } from './fake-search-worker.ts';
import { SEARCH_ENABLED_KEY } from './search-session.ts';
import { preloadLazyRoutes } from '../../test/lazy-routes.ts';

const WORKSPACE = 'workspace-test-01';
const NOTE = 'note-plans-0001';
const editors: Editor[] = [];

beforeEach(() => {
  localStorage.clear();
});
afterEach(() => {
  for (const editor of editors.splice(0)) editor.destroy();
});

/** The app on in-memory storage, with one note of two blocks and a fake search worker. */
async function renderApp() {
  const localStore = createLocalStore(memoryPersistence());
  const workspace = localStore.openDoc(workspaceDocName(WORKSPACE));
  await workspace.whenSynced;
  addDocEntry(
    workspace.doc,
    { id: NOTE, kind: 'note', title: 'Plans', createdAt: 1 },
    LOCAL_ORIGIN,
  );
  const note = localStore.openDoc(noteDocName(WORKSPACE, NOTE));
  await note.whenSynced;
  const writer = new Editor({ extensions: noteExtensions(note.doc) });
  editors.push(writer);
  writer.commands.setContent('<p>Agenda</p><p>Launch on Thursday</p>');

  const worker = fakeSearchWorker({
    hits: [
      {
        docName: noteDocName(WORKSPACE, NOTE),
        kind: 'block',
        index: 1,
        text: 'Launch on Thursday',
        score: 0.7,
      },
      // A note deleted since it was indexed: not shown.
      {
        docName: noteDocName(WORKSPACE, 'note-gone-0001'),
        kind: 'block',
        index: 0,
        text: 'Old',
        score: 0.5,
      },
    ],
  });
  const router = createAppRouter({
    history: createMemoryHistory({ initialEntries: [`/w/${WORKSPACE}`] }),
    localStore,
    startSearchWorker: () => worker,
  });
  render(<RouterProvider router={router} />);
  return { router, worker };
}

beforeAll(preloadLazyRoutes);

describe('search palette', () => {
  it('opens with Ctrl+K, finds by meaning, and opens the note at the block', async () => {
    const user = userEvent.setup();
    const { router, worker } = await renderApp();
    await screen.findByRole('button', { name: /Search notes/ });

    await user.keyboard('{Control>}k{/Control}');
    const dialog = await screen.findByRole('dialog', { name: 'Search notes' });
    const box = within(dialog).getByRole('combobox', { name: 'Search notes by meaning' });
    expect(box).toHaveFocus();
    expect(localStorage.getItem(SEARCH_ENABLED_KEY)).toBe('1');

    await user.type(box, 'when is the launch?');
    const option = await within(dialog).findByRole('option', {
      name: /^Plans\s*Launch on Thursday$/,
    });
    expect(worker.search).toHaveBeenLastCalledWith(WORKSPACE, 'when is the launch?', 8);
    expect(within(dialog).getAllByRole('option')).toHaveLength(1);
    expect(box).toHaveAttribute('aria-expanded', 'true');
    expect(within(dialog).getByRole('status')).toHaveTextContent('1 result.');

    await user.keyboard('{ArrowDown}');
    expect(option).toHaveAttribute('aria-selected', 'true');
    expect(box).toHaveAttribute('aria-activedescendant', option.id);

    await user.keyboard('{Enter}');
    await waitFor(() => expect(dialog).not.toHaveAttribute('open'));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/w/${WORKSPACE}/n/${NOTE}`));
    // The editor took the cursor to the block, lit it, and the address lost `?block`.
    const content = await screen.findByRole('textbox', { name: 'Note content' });
    await waitFor(() => expect(content.querySelector('.kp-search-hit')).not.toBeNull());
    expect(content.querySelector('.kp-search-hit')).toHaveTextContent('Launch on Thursday');
    await waitFor(() => expect(router.state.location.search).toEqual({}));
  });

  it('opens from its button, and says what it is doing before anything is typed', async () => {
    const user = userEvent.setup();
    await renderApp();
    await user.click(await screen.findByRole('button', { name: /Search notes/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Search notes' });
    await waitFor(() =>
      expect(within(dialog).getByRole('status')).toHaveTextContent('Searches run on this device.'),
    );
    await user.click(within(dialog).getByRole('button', { name: /close search/ }));
    expect(dialog).not.toHaveAttribute('open');
  });

  it('starts by itself on a later visit once search has been used', async () => {
    localStorage.setItem(SEARCH_ENABLED_KEY, '1');
    const { worker } = await renderApp();
    await waitFor(() => expect(worker.index).toHaveBeenCalled(), { timeout: 3_000 });
  });
});
