import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  AccountApiError,
  type AccountApi,
  type SessionInfo,
  type ShareLinkInfo,
} from '../../lib/account/account-api.ts';
import { createAccountStore } from '../../lib/account/account-store.ts';
import { createLocalStore } from '../../lib/local-store/index.ts';
import { memoryPersistence } from '../../lib/local-store/memory-persistence.ts';
import { createShareGrants } from '../../lib/share/share-grants.ts';
import { createAppRouter } from '../../router.tsx';
import { preloadLazyRoutes } from '../../test/lazy-routes.ts';

const WORKSPACE = 'workspace-share-01';
const ADA = { id: 'user-ada', email: 'ada@example.test', name: 'Ada' };
const LINK_TOKEN = 'T'.repeat(43);

function fakeApi(session: SessionInfo) {
  let links: ShareLinkInfo[] = [];
  return {
    session: vi.fn(() => Promise.resolve(session)),
    signUp: vi.fn(() => Promise.resolve()),
    verifyEmail: vi.fn(() => Promise.resolve(ADA)),
    signIn: vi.fn(() => Promise.resolve(ADA)),
    signOut: vi.fn(() => Promise.resolve()),
    deleteAccount: vi.fn((_confirmEmail: string) => Promise.resolve()),
    requestPasswordReset: vi.fn(() => Promise.resolve()),
    resetPassword: vi.fn(() => Promise.resolve(ADA)),
    connectToken: vi.fn(() => Promise.resolve({ token: 't', expiresAt: Date.now() + 900_000 })),
    publishWorkspace: vi.fn((id: string) => Promise.resolve({ id, role: 'owner' as const })),
    googleStartUrl: (next: string) => `http://sync.test/auth/google/start?next=${next}`,
    createShareLink: vi.fn(
      (
        _workspaceId: string,
        input: { permission: 'view' | 'edit'; expiresInDays: 1 | 7 | 30 | null },
      ) => {
        const link: ShareLinkInfo = {
          id: `share-${String(links.length + 1).padStart(4, '0')}`,
          permission: input.permission,
          createdAt: Date.UTC(2026, 11, 4),
          expiresAt:
            input.expiresInDays === null ? null : Date.UTC(2026, 11, 4 + input.expiresInDays),
        };
        links = [...links, link];
        return Promise.resolve({ link, url: `http://app.test/s/${LINK_TOKEN}` });
      },
    ),
    listShareLinks: vi.fn(() => Promise.resolve(links)),
    revokeShareLink: vi.fn((_workspaceId: string, id: string) => {
      links = links.filter((link) => link.id !== id);
      return Promise.resolve();
    }),
    redeemShareLink: vi.fn((_token: string) =>
      Promise.resolve({
        token: 'grant',
        expiresAt: Date.now() + 900_000,
        workspaceId: WORKSPACE,
        role: 'viewer' as const,
      }),
    ),
  } satisfies AccountApi;
}

async function renderApp(path: string, session: SessionInfo) {
  const api = fakeApi(session);
  const account = createAccountStore({ api, storage: null });
  const shares = createShareGrants({ api, storage: null });
  await account.refresh();
  const restart = vi.fn();
  const router = createAppRouter({
    history: createMemoryHistory({ initialEntries: [path] }),
    localStore: createLocalStore(memoryPersistence(new Map())),
    account,
    shares,
    restart,
  });
  render(
    <StrictMode>
      <RouterProvider router={router} />
    </StrictMode>,
  );
  return { api, account, shares, router, restart };
}

const OWNER: SessionInfo = {
  user: ADA,
  workspaces: [{ id: WORKSPACE, role: 'owner' }],
  providers: { google: false },
};
const SIGNED_OUT: SessionInfo = { user: null, workspaces: [], providers: { google: false } };

afterEach(() => {
  localStorage.clear();
});

// User-event typing and two app renders per test: more than 5 s under a full parallel run.

beforeAll(preloadLazyRoutes);

describe('share dialog', { timeout: 15_000 }, () => {
  it('creates view and edit links, copies one, revokes one, and gives focus back', async () => {
    const user = userEvent.setup();
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    const { api } = await renderApp(`/w/${WORKSPACE}`, OWNER);

    const share = await screen.findByRole('button', { name: 'Share' });
    await user.click(share);
    const dialog = await screen.findByRole('dialog', { name: 'Share this workspace' });
    expect(dialog).toHaveAccessibleDescription(/Anyone with a link can open every note/);
    expect(await within(dialog).findByText('No links yet.')).toBeVisible();

    await user.click(within(dialog).getByRole('radio', { name: 'Edit' }));
    await user.selectOptions(within(dialog).getByRole('combobox', { name: 'Link expires' }), '7');
    await user.click(within(dialog).getByRole('button', { name: 'Create link' }));
    expect(api.createShareLink).toHaveBeenCalledWith(WORKSPACE, {
      permission: 'edit',
      expiresInDays: 7,
    });
    const url = await within(dialog).findByRole('textbox', { name: /^New link \(Can edit, until/ });
    expect(url).toHaveValue(`http://app.test/s/${LINK_TOKEN}`);
    await user.click(within(dialog).getByRole('button', { name: 'Copy link' }));
    expect(writeText).toHaveBeenCalledWith(`http://app.test/s/${LINK_TOKEN}`);
    expect(within(dialog).getByRole('status')).toHaveTextContent('Link copied.');

    await user.click(within(dialog).getByRole('button', { name: 'Create link' }));
    const list = within(dialog).getByRole('region', { name: 'Working links' });
    await waitFor(() => expect(within(list).getAllByRole('listitem')).toHaveLength(2));
    await user.click(
      within(list).getAllByRole('button', { name: /^Revoke link: Can edit/ })[0] as HTMLElement,
    );
    await waitFor(() => expect(within(list).getAllByRole('listitem')).toHaveLength(1));
    expect(api.revokeShareLink).toHaveBeenCalledWith(WORKSPACE, 'share-0001');
    expect(within(dialog).getByRole('status')).toHaveTextContent(
      'Anyone using it loses access now.',
    );

    await user.click(within(dialog).getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(share).toHaveFocus();
  });

  it('is offered only to members who may share', async () => {
    await renderApp(`/w/${WORKSPACE}`, {
      ...OWNER,
      workspaces: [{ id: WORKSPACE, role: 'viewer' }],
    });
    expect(await screen.findByText('Synced to your account')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Share' })).toBeNull();
  });
});

describe('opening a share link', { timeout: 15_000 }, () => {
  it('opens the workspace it grants, read-only for a view link, and leaves the link out of history', async () => {
    const { router, shares } = await renderApp(`/s/${LINK_TOKEN}`, SIGNED_OUT);
    await waitFor(() => expect(router.state.location.pathname).toBe(`/w/${WORKSPACE}`));
    expect(shares.getSnapshot().live.get(WORKSPACE)).toBe('viewer');
    const sync = await screen.findByRole('region', { name: 'Sync' });
    expect(within(sync).getByText('Shared with you')).toBeVisible();
    expect(within(sync).getByText('Can view')).toBeVisible();
    expect(screen.getByRole('button', { name: 'New note' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'New board' })).toBeDisabled();
    // Back doesn't return to the link page.
    router.history.back();
    await waitFor(() => expect(router.state.location.pathname).not.toMatch(/^\/s\//));
  });

  it('says so when the link has expired or was revoked', async () => {
    const api = fakeApi(SIGNED_OUT);
    api.redeemShareLink.mockRejectedValueOnce(new AccountApiError(400, 'invalid_link'));
    const account = createAccountStore({ api, storage: null });
    await account.refresh();
    const router = createAppRouter({
      history: createMemoryHistory({ initialEntries: [`/s/${LINK_TOKEN}`] }),
      localStore: createLocalStore(memoryPersistence(new Map())),
      account,
      shares: createShareGrants({ api, storage: null }),
    });
    render(<RouterProvider router={router} />);
    expect(await screen.findByRole('heading', { name: 'This link didn’t work' })).toBeVisible();
    expect(screen.getByRole('alert')).toHaveTextContent('expired or was revoked');
  });

  it('keeps a workspace whose link ended read-only, and says why', async () => {
    localStorage.setItem(
      'knitpad:shares',
      JSON.stringify([{ workspaceId: WORKSPACE, role: 'editor', link: '', ended: true }]),
    );
    const api = fakeApi(SIGNED_OUT);
    const account = createAccountStore({ api, storage: null });
    await account.refresh();
    const router = createAppRouter({
      history: createMemoryHistory({ initialEntries: [`/w/${WORKSPACE}`] }),
      localStore: createLocalStore(memoryPersistence(new Map())),
      account,
      shares: createShareGrants({ api, storage: localStorage }),
    });
    render(<RouterProvider router={router} />);
    const sync = await screen.findByRole('region', { name: 'Sync' });
    expect(within(sync).getByText('Access ended')).toBeVisible();
    expect(within(sync).getByText(/revoked or expired/)).toBeVisible();
    expect(screen.getByRole('button', { name: 'New note' })).toBeDisabled();
  });

  it('refuses a path that is not a link token', async () => {
    await renderApp('/s/not-a-token', SIGNED_OUT);
    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeVisible();
  });
});

describe('read-only views for viewers', { timeout: 15_000 }, () => {
  /** Makes something as the owner on `data`, then reopens `path` there as a view-only member. */
  async function asViewer(data: Map<string, Uint8Array[]>, path: string) {
    document.body.innerHTML = '';
    const api = fakeApi({ ...OWNER, workspaces: [{ id: WORKSPACE, role: 'viewer' }] });
    const account = createAccountStore({ api, storage: null });
    await account.refresh();
    const router = createAppRouter({
      history: createMemoryHistory({ initialEntries: [path] }),
      localStore: createLocalStore(memoryPersistence(data)),
      account,
      shares: null,
    });
    render(<RouterProvider router={router} />);
  }

  async function asOwner(data: Map<string, Uint8Array[]>) {
    const api = fakeApi(OWNER);
    const account = createAccountStore({ api, storage: null });
    await account.refresh();
    const router = createAppRouter({
      history: createMemoryHistory({ initialEntries: [`/w/${WORKSPACE}`] }),
      localStore: createLocalStore(memoryPersistence(data)),
      account,
      shares: null,
    });
    render(<RouterProvider router={router} />);
    return router;
  }

  it('shows a note without the toolbar, not editable, with a notice', async () => {
    const user = userEvent.setup();
    const data = new Map<string, Uint8Array[]>();
    const router = await asOwner(data);
    await user.click(await screen.findByRole('button', { name: 'New note' }));
    // The title only: typing into the editor body needs layout jsdom doesn't have.
    await user.keyboard('Plans');
    await waitFor(() =>
      expect(screen.getByRole('textbox', { name: 'Title' })).toHaveValue('Plans'),
    );
    const path = router.state.location.pathname;

    await asViewer(data, path);
    const content = await screen.findByRole('textbox', { name: 'Note content' });
    await waitFor(() =>
      expect(screen.getByRole('textbox', { name: 'Title' })).toHaveValue('Plans'),
    );
    expect(content).toHaveAttribute('contenteditable', 'false');
    expect(content).toHaveAttribute('aria-readonly', 'true');
    expect(screen.getByRole('textbox', { name: 'Title' })).toHaveAttribute('readonly');
    expect(screen.queryByRole('toolbar')).toBeNull();
    expect(screen.getByText(/View only: you can read this note/)).toBeVisible();
    expect(screen.getByRole('button', { name: 'New note' })).toBeDisabled();
  });

  it('shows a board without grips, edit buttons or forms', async () => {
    const user = userEvent.setup();
    const data = new Map<string, Uint8Array[]>();
    const router = await asOwner(data);
    await user.click(await screen.findByRole('button', { name: 'New board' }));
    await user.click(await screen.findByRole('button', { name: 'Add To do, Doing and Done' }));
    await user.type(screen.getByRole('textbox', { name: 'New card in To do' }), 'Read me{Enter}');
    await screen.findByRole('button', { name: 'Move Read me' });
    const path = router.state.location.pathname;

    await asViewer(data, path);
    expect(await screen.findByText('Read me')).toBeVisible();
    expect(screen.getByText(/View only: you can read this board/)).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Move Read me' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Edit Read me' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Rename column To do' })).toBeNull();
    expect(screen.queryByRole('textbox', { name: 'New card in To do' })).toBeNull();
    expect(screen.queryByRole('textbox', { name: 'New column' })).toBeNull();
    expect(screen.getByRole('textbox', { name: 'Board title' })).toHaveAttribute('readonly');
  });
});

describe('sign out and clear this device', { timeout: 15_000 }, () => {
  it('asks first, then signs out, clears and restarts the app', async () => {
    const user = userEvent.setup();
    const { api, restart } = await renderApp('/', OWNER);
    await user.click(await screen.findByRole('button', { name: 'Account: Ada' }));
    await user.click(screen.getByRole('button', { name: 'Sign out and clear this device…' }));
    const confirm = screen.getByRole('group', { name: 'Clear this device?' });
    expect(confirm).toHaveTextContent(/including workspaces you haven.t published/);
    await user.click(within(confirm).getByRole('button', { name: 'Cancel' }));
    expect(api.signOut).not.toHaveBeenCalled();

    localStorage.setItem('knitpad:identity', '{}');
    await user.click(screen.getByRole('button', { name: 'Sign out and clear this device…' }));
    await user.click(screen.getByRole('button', { name: 'Sign out and clear' }));
    await waitFor(() => expect(restart).toHaveBeenCalledTimes(1));
    expect(api.signOut).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem('knitpad:identity')).toBeNull();
  });

  it('clears nothing when the server can’t be reached', async () => {
    const user = userEvent.setup();
    const { api, restart } = await renderApp('/', OWNER);
    api.signOut.mockRejectedValueOnce(new AccountApiError(0, 'network'));
    localStorage.setItem('knitpad:identity', '{}');
    await user.click(await screen.findByRole('button', { name: 'Account: Ada' }));
    await user.click(screen.getByRole('button', { name: 'Sign out and clear this device…' }));
    await user.click(screen.getByRole('button', { name: 'Sign out and clear' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Can’t reach the sync server.');
    expect(restart).not.toHaveBeenCalled();
    expect(localStorage.getItem('knitpad:identity')).toBe('{}');
  });
});
