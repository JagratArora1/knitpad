import { addCard, addColumn } from '@knitpad/shared';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import { StrictMode } from 'react';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { createLocalStore } from '../../lib/local-store/index.ts';
import { memoryPersistence } from '../../lib/local-store/memory-persistence.ts';
import { createAppRouter } from '../../router.tsx';
import { Board } from './board.tsx';
import { preloadLazyRoutes } from '../../test/lazy-routes.ts';

const WORKSPACE = 'workspace-test-01';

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

/** The cards of a column, top to bottom, by their visible titles. */
function cardsIn(column: string): string[] {
  const list = screen.getByRole('list', { name: `${column} cards` });
  return within(list)
    .queryAllByRole('listitem')
    .map((item) => item.querySelector('p')?.textContent ?? '');
}

/** A new board with To do (a, b), Doing and Done. */
async function boardWithCards(user: UserEvent) {
  const app = renderApp(`/w/${WORKSPACE}`);
  await user.click(await screen.findByRole('button', { name: 'New board' }));
  await user.click(await screen.findByRole('button', { name: 'Add To do, Doing and Done' }));
  for (const title of ['a', 'b']) {
    await user.type(screen.getByRole('textbox', { name: 'New card in To do' }), `${title}{Enter}`);
  }
  await waitFor(() => expect(cardsIn('To do')).toEqual(['a', 'b']));
  return app;
}

beforeEach(() => {
  localStorage.clear();
});

// Many keystrokes through user-event: well past 5 s when the whole suite runs in parallel.

beforeAll(preloadLazyRoutes);

describe('board', { timeout: 15_000 }, () => {
  it('is created from the sidebar, starts empty, and lists itself by its title', async () => {
    const user = userEvent.setup();
    const { router } = renderApp(`/w/${WORKSPACE}`);
    expect(await screen.findByText('No boards yet.')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'New board' }));
    await waitFor(() =>
      expect(router.state.location.pathname).toMatch(
        new RegExp(`^/w/${WORKSPACE}/b/[A-Za-z0-9_-]{21}$`),
      ),
    );
    expect(await screen.findByRole('region', { name: 'Empty board' })).toBeVisible();
    await user.type(screen.getByRole('textbox', { name: 'Board title' }), 'Launch');
    const boards = screen.getByRole('navigation', { name: 'Boards' });
    expect(within(boards).getByRole('link', { name: 'Launch' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  it('adds, renames and deletes columns and cards', async () => {
    const user = userEvent.setup();
    await boardWithCards(user);
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(
      expect.arrayContaining(['To do', 'Doing', 'Done']),
    );

    await user.type(screen.getByRole('textbox', { name: 'New column' }), 'Blocked');
    await user.click(screen.getByRole('button', { name: 'Add column' }));
    expect(await screen.findByRole('region', { name: 'Blocked' })).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Rename column Blocked' }));
    const name = screen.getByRole('textbox', { name: 'Column name' });
    await user.clear(name);
    await user.type(name, 'Waiting{Enter}');
    expect(await screen.findByRole('region', { name: 'Waiting' })).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Edit b' }));
    const title = screen.getByRole('textbox', { name: 'Card title' });
    expect(title).toHaveFocus();
    await user.clear(title);
    await user.type(title, 'bee{Enter}');
    await waitFor(() => expect(cardsIn('To do')).toEqual(['a', 'bee']));

    await user.click(screen.getByRole('button', { name: 'Delete a' }));
    await waitFor(() => expect(cardsIn('To do')).toEqual(['bee']));
    expect(screen.getByText('Deleted a.')).toBeInTheDocument();

    const waiting = screen.getByRole('region', { name: 'Waiting' });
    await user.click(within(waiting).getByRole('button', { name: 'Delete column' }));
    await user.click(within(waiting).getByRole('button', { name: 'Delete Waiting and its cards' }));
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Waiting' })).toBeNull());
  });

  it('moves a card with the keyboard: pick up, move, drop, all announced', async () => {
    const user = userEvent.setup();
    await boardWithCards(user);
    const grip = screen.getByRole('button', { name: 'Move a' });
    expect(grip).toHaveAccessibleDescription(/Press Space or Enter to pick up the card/);
    grip.focus();

    await user.keyboard(' ');
    expect(screen.getByRole('button', { name: 'Move a' })).toHaveAttribute('aria-pressed', 'true');
    // While lifted, the live region gives the keys; the instructions aren't repeated (D67).
    expect(screen.getByRole('button', { name: 'Move a' })).not.toHaveAccessibleDescription();
    expect(
      screen.getByText(
        'Picked up a, column To do, position 1 of 2. Use the arrow keys to move it, Space to drop it, Escape to cancel.',
      ),
    ).toBeInTheDocument();

    await user.keyboard('{ArrowDown}');
    expect(screen.getByText('a: column To do, position 2 of 2.')).toBeInTheDocument();
    expect(cardsIn('To do')).toEqual(['b', 'a']);

    await user.keyboard('{ArrowRight}');
    expect(screen.getByText('a: column Doing, position 1 of 1.')).toBeInTheDocument();
    // Shown in place, focus kept on the card, though it moved to another column's list.
    expect(cardsIn('Doing')).toEqual(['a']);
    expect(screen.getByRole('button', { name: 'Move a' })).toHaveFocus();

    await user.keyboard('{Enter}');
    expect(screen.getByText('Dropped a in column Doing, position 1 of 1.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Move a' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('button', { name: 'Move a' })).toHaveAccessibleDescription(
      /Press Space or Enter to pick up the card/,
    );
    expect(screen.getByRole('button', { name: 'Move a' })).toHaveFocus();
    expect(cardsIn('To do')).toEqual(['b']);
    expect(cardsIn('Doing')).toEqual(['a']);
  });

  it('cancels a keyboard move with Escape, or by tabbing away, leaving the board as it was', async () => {
    const user = userEvent.setup();
    await boardWithCards(user);
    screen.getByRole('button', { name: 'Move b' }).focus();
    await user.keyboard(' {ArrowUp}{ArrowRight}');
    expect(cardsIn('Doing')).toEqual(['b']);
    await user.keyboard('{Escape}');
    expect(
      screen.getByText('Move cancelled. b is back in column To do, position 2 of 2.'),
    ).toBeInTheDocument();
    expect(cardsIn('To do')).toEqual(['a', 'b']);
    expect(cardsIn('Doing')).toEqual([]);
    expect(screen.getByRole('button', { name: 'Move b' })).toHaveFocus();

    await user.keyboard(' {ArrowUp}');
    expect(cardsIn('To do')).toEqual(['b', 'a']);
    await user.tab();
    expect(cardsIn('To do')).toEqual(['a', 'b']);
    expect(screen.getByRole('button', { name: 'Move b' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('keeps the board after a reload (it lives in the board doc)', async () => {
    const user = userEvent.setup();
    const { router, data } = await boardWithCards(user);
    screen.getByRole('button', { name: 'Move a' }).focus();
    await user.keyboard(' {ArrowRight}{ArrowRight} ');
    await waitFor(() => expect(cardsIn('Done')).toEqual(['a']));
    const path = router.state.location.pathname;
    document.body.innerHTML = '';
    renderApp(path, data);
    await waitFor(() => expect(cardsIn('Done')).toEqual(['a']));
    expect(cardsIn('To do')).toEqual(['b']);
  });

  it('undoes and redoes this person’s changes with the buttons and the keyboard, announced', async () => {
    const user = userEvent.setup();
    await boardWithCards(user);
    const undo = screen.getByRole('button', { name: 'Undo' });
    const redo = screen.getByRole('button', { name: 'Redo' });
    expect(undo).not.toHaveAttribute('aria-disabled');
    expect(redo).toHaveAttribute('aria-disabled', 'true');

    await user.click(screen.getByRole('button', { name: 'Delete a' }));
    await waitFor(() => expect(cardsIn('To do')).toEqual(['b']));
    await user.click(undo);
    await waitFor(() => expect(cardsIn('To do')).toEqual(['a', 'b']));
    expect(screen.getByText('Undone.')).toBeInTheDocument();
    expect(redo).not.toHaveAttribute('aria-disabled');
    await user.click(redo);
    await waitFor(() => expect(cardsIn('To do')).toEqual(['b']));
    expect(screen.getByText('Redone.')).toBeInTheDocument();

    // On the page, outside a text field (focus is on the Redo button).
    await user.keyboard('{Control>}z{/Control}');
    await waitFor(() => expect(cardsIn('To do')).toEqual(['a', 'b']));
    await user.keyboard('{Control>}{Shift>}z{/Shift}{/Control}');
    await waitFor(() => expect(cardsIn('To do')).toEqual(['b']));
    await user.keyboard('{Control>}z{/Control}{Control>}y{/Control}');
    await waitFor(() => expect(cardsIn('To do')).toEqual(['b']));
    await user.keyboard('{Control>}y{/Control}');
    expect(screen.getByText('Nothing to redo.')).toBeInTheDocument();

    // Each change is one step: deleting a, adding b, adding a, then the three starter columns.
    for (let i = 0; i < 4; i += 1) await user.keyboard('{Control>}z{/Control}');
    expect(await screen.findByRole('region', { name: 'Empty board' })).toBeVisible();
    expect(undo).toHaveAttribute('aria-disabled', 'true');
    await user.keyboard('{Control>}z{/Control}');
    expect(screen.getByText('Nothing to undo.')).toBeInTheDocument();
  });

  it('leaves Ctrl+Z in a text field to the field', async () => {
    const user = userEvent.setup();
    await boardWithCards(user);
    await user.type(screen.getByRole('textbox', { name: 'New card in To do' }), 'draft');
    await user.keyboard('{Control>}z{/Control}');
    expect(cardsIn('To do')).toEqual(['a', 'b']);
    expect(screen.queryByText('Undone.')).toBeNull();
  });
});

describe('board undo with changes from another device', () => {
  /** A board doc with one column, as if made on another device. */
  function sharedBoard(): { here: Y.Doc; elsewhere: Y.Doc } {
    const elsewhere = new Y.Doc();
    addColumn(elsewhere, { id: 'col-todo', title: 'To do' }, 'remote');
    const here = new Y.Doc();
    Y.applyUpdate(here, Y.encodeStateAsUpdate(elsewhere), 'remote');
    return { here, elsewhere };
  }

  it('takes back only this person’s change, never one that arrived from another device', async () => {
    const user = userEvent.setup();
    const { here, elsewhere } = sharedBoard();
    render(<Board board={here} />);
    const undo = screen.getByRole('button', { name: 'Undo' });
    expect(undo).toHaveAttribute('aria-disabled', 'true');

    act(() => {
      addCard(elsewhere, { id: 'card-theirs', columnId: 'col-todo', title: 'theirs' }, 'remote');
      Y.applyUpdate(here, Y.encodeStateAsUpdate(elsewhere), 'remote');
    });
    await waitFor(() => expect(cardsIn('To do')).toEqual(['theirs']));
    expect(undo).toHaveAttribute('aria-disabled', 'true');

    await user.type(screen.getByRole('textbox', { name: 'New card in To do' }), 'mine{Enter}');
    await waitFor(() => expect(cardsIn('To do')).toEqual(['theirs', 'mine']));
    await user.click(undo);
    await waitFor(() => expect(cardsIn('To do')).toEqual(['theirs']));
    expect(undo).toHaveAttribute('aria-disabled', 'true');
  });

  it('offers no undo to a viewer', () => {
    render(<Board board={sharedBoard().here} readOnly />);
    expect(screen.queryByRole('group', { name: 'Undo and redo' })).toBeNull();
  });
});
