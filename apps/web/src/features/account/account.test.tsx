import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  AccountApiError,
  type AccountApi,
  type SessionInfo,
} from '../../lib/account/account-api.ts';
import { createAccountStore } from '../../lib/account/account-store.ts';
import { createLocalStore } from '../../lib/local-store/index.ts';
import { memoryPersistence } from '../../lib/local-store/memory-persistence.ts';
import { createAppRouter } from '../../router.tsx';
import { initials } from './initials.ts';
import { preloadLazyRoutes } from '../../test/lazy-routes.ts';

const ADA = { id: 'user-ada', email: 'ada@example.test', name: 'Ada Lovelace' };
const WORKSPACE = 'workspace-test-01';
const SIGNED_OUT: SessionInfo = { user: null, workspaces: [], providers: { google: true } };

/** An API that answers `session` with whatever `current` holds; the rest are mocks. */
function fakeApi(initial: SessionInfo) {
  let current = initial;
  const api = {
    session: vi.fn(() => Promise.resolve(current)),
    signUp: vi.fn((_input: { email: string; password: string; name: string }) => Promise.resolve()),
    verifyEmail: vi.fn((_token: string) => {
      current = { ...current, user: ADA };
      return Promise.resolve(ADA);
    }),
    signIn: vi.fn((_input: { email: string; password: string }) => {
      current = { ...current, user: ADA };
      return Promise.resolve(ADA);
    }),
    signOut: vi.fn(() => {
      current = SIGNED_OUT;
      return Promise.resolve();
    }),
    deleteAccount: vi.fn((_confirmEmail: string) => {
      current = SIGNED_OUT;
      return Promise.resolve();
    }),
    requestPasswordReset: vi.fn((_email: string) => Promise.resolve()),
    resetPassword: vi.fn((_token: string, _password: string) => Promise.resolve(ADA)),
    connectToken: vi.fn(() => Promise.resolve({ token: 't', expiresAt: Date.now() + 900_000 })),
    publishWorkspace: vi.fn((id: string) => {
      current = { ...current, workspaces: [{ id, role: 'owner' }] };
      return Promise.resolve({ id, role: 'owner' as const });
    }),
    googleStartUrl: (next: string) => `http://sync.test/auth/google/start?next=${next}`,
    createShareLink: vi.fn((_workspaceId: string, input: { permission: 'view' | 'edit' }) =>
      Promise.resolve({
        link: { id: 'share-0001', permission: input.permission, createdAt: 1, expiresAt: null },
        url: 'http://app.test/s/token',
      }),
    ),
    listShareLinks: vi.fn((_workspaceId: string) =>
      Promise.resolve<
        { id: string; permission: 'view' | 'edit'; createdAt: number; expiresAt: number | null }[]
      >([]),
    ),
    revokeShareLink: vi.fn((_workspaceId: string, _shareId: string) => Promise.resolve()),
    redeemShareLink: vi.fn((_token: string) =>
      Promise.resolve({
        token: 't',
        expiresAt: 1,
        workspaceId: 'workspace-01',
        role: 'viewer' as const,
      }),
    ),
  } satisfies AccountApi;
  return api;
}

async function renderApp(path: string, session: SessionInfo) {
  const api = fakeApi(session);
  const account = createAccountStore({ api, storage: null });
  await account.refresh();
  const router = createAppRouter({
    history: createMemoryHistory({ initialEntries: [path] }),
    localStore: createLocalStore(memoryPersistence(new Map())),
    account,
  });
  render(
    <StrictMode>
      <RouterProvider router={router} />
    </StrictMode>,
  );
  return { api, account, router };
}

afterEach(() => {
  localStorage.clear();
});

beforeAll(preloadLazyRoutes);

describe('sign in', () => {
  it('signs in with email and password and goes where the person was headed', async () => {
    const user = userEvent.setup();
    const { api, router } = await renderApp('/sign-in?next=%2Fw%2Fworkspace-test-01', SIGNED_OUT);
    expect(await screen.findByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
    expect(screen.getByRole('link', { name: 'Continue with Google' })).toHaveAttribute(
      'href',
      'http://sync.test/auth/google/start?next=/w/workspace-test-01',
    );
    await user.type(screen.getByLabelText('Email'), 'ada@example.test');
    await user.type(screen.getByLabelText('Password'), 'correct horse battery');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/w/workspace-test-01'));
    expect(api.signIn).toHaveBeenCalledWith({
      email: 'ada@example.test',
      password: 'correct horse battery',
    });
    // The header now shows the account.
    expect(await screen.findByRole('button', { name: 'Account: Ada Lovelace' })).toBeVisible();
  });

  it('explains a refused sign-in in an alert, and offers no Google button without Google', async () => {
    const user = userEvent.setup();
    const { api } = await renderApp('/sign-in', { ...SIGNED_OUT, providers: { google: false } });
    api.signIn.mockRejectedValueOnce(new AccountApiError(401, 'invalid_credentials'));
    await user.type(await screen.findByLabelText('Email'), 'ada@example.test');
    await user.type(screen.getByLabelText('Password'), 'wrong');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'That email and password don’t match an account.',
    );
    expect(screen.queryByRole('link', { name: 'Continue with Google' })).toBeNull();
  });

  it('says when Google sign-in did not finish', async () => {
    await renderApp('/sign-in?error=google', SIGNED_OUT);
    expect(await screen.findByRole('alert')).toHaveTextContent('Google sign-in didn’t finish.');
  });
});

describe('sign up', () => {
  it('checks the fields first, then asks the person to confirm their email', async () => {
    const user = userEvent.setup();
    const { api } = await renderApp('/sign-up', SIGNED_OUT);
    await user.click(await screen.findByRole('button', { name: 'Create account' }));
    expect(screen.getByLabelText('Name')).toHaveAccessibleDescription(
      'Enter the name others will see.',
    );
    expect(screen.getByLabelText('Password')).toHaveAttribute('aria-invalid', 'true');
    expect(api.signUp).not.toHaveBeenCalled();

    await user.type(screen.getByLabelText('Name'), 'Ada');
    await user.type(screen.getByLabelText('Email'), 'ada@example.test');
    await user.type(screen.getByLabelText('Password'), 'correct horse battery');
    await user.click(screen.getByRole('button', { name: 'Create account' }));
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Check your email' }),
    ).toBeVisible();
    expect(screen.getByText('ada@example.test')).toBeVisible();
    expect(api.signUp).toHaveBeenCalledWith({
      name: 'Ada',
      email: 'ada@example.test',
      password: 'correct horse battery',
    });
    await user.click(screen.getByRole('button', { name: 'Send it again' }));
    expect(await screen.findByText(/^Sent again\./)).toHaveAttribute('role', 'status');
    expect(api.signUp).toHaveBeenCalledTimes(2);
  });
});

describe('email links', () => {
  it('confirms an email once, even under StrictMode, and takes the token out of the URL', async () => {
    const { api, router } = await renderApp('/verify-email?token=link-token-1', SIGNED_OUT);
    expect(await screen.findByRole('heading', { level: 1, name: 'You’re in' })).toBeVisible();
    expect(api.verifyEmail).toHaveBeenCalledTimes(1);
    expect(api.verifyEmail).toHaveBeenCalledWith('link-token-1');
    expect(router.state.location.searchStr).toBe('');
  });

  it('says when a link is dead', async () => {
    const api = fakeApi(SIGNED_OUT);
    api.verifyEmail.mockRejectedValueOnce(new AccountApiError(400, 'invalid_link'));
    const account = createAccountStore({ api, storage: null });
    await account.refresh();
    const router = createAppRouter({
      history: createMemoryHistory({ initialEntries: ['/verify-email?token=dead-token'] }),
      localStore: createLocalStore(memoryPersistence(new Map())),
      account,
    });
    render(<RouterProvider router={router} />);
    expect(
      await screen.findByRole('heading', { level: 1, name: 'This link didn’t work' }),
    ).toBeVisible();
    expect(screen.getByRole('alert')).toHaveTextContent('expired or has already been used');
  });

  it('asks for an address without a token, and sets a new password with one', async () => {
    const user = userEvent.setup();
    const first = await renderApp('/reset-password', SIGNED_OUT);
    await user.type(await screen.findByLabelText('Email'), 'ada@example.test');
    await user.click(screen.getByRole('button', { name: 'Send link' }));
    expect(await screen.findByText(/^If an account uses that address/)).toHaveAttribute(
      'role',
      'status',
    );
    expect(first.api.requestPasswordReset).toHaveBeenCalledWith('ada@example.test');
    first.router.history.destroy();
    document.body.innerHTML = '';

    const second = await renderApp('/reset-password?token=reset-token-1', SIGNED_OUT);
    await user.type(await screen.findByLabelText('New password'), 'a brand new password');
    await user.click(screen.getByRole('button', { name: 'Save password and sign in' }));
    await waitFor(() => expect(second.router.state.location.pathname).toBe('/'));
    expect(second.api.resetPassword).toHaveBeenCalledWith('reset-token-1', 'a brand new password');
  });
});

describe('account menu and workspace sync', () => {
  it('offers sign-in from a local workspace when signed out', async () => {
    await renderApp(`/w/${WORKSPACE}`, SIGNED_OUT);
    const sync = await screen.findByRole('region', { name: 'Sync' });
    expect(within(sync).getByRole('link', { name: 'Sign in to sync' })).toHaveAttribute(
      'href',
      `/sign-in?next=%2Fw%2F${WORKSPACE}`,
    );
    expect(within(screen.getByRole('banner')).getByRole('link', { name: 'Sign in' })).toBeVisible();
  });

  it('publishes a local workspace, then shows it as synced', async () => {
    const user = userEvent.setup();
    const { api } = await renderApp(`/w/${WORKSPACE}`, { ...SIGNED_OUT, user: ADA });
    const sync = await screen.findByRole('region', { name: 'Sync' });
    await user.click(within(sync).getByRole('button', { name: 'Publish to sync' }));
    expect(await within(sync).findByText('Synced to your account')).toBeVisible();
    expect(within(sync).getByText('Owner')).toBeVisible();
    expect(api.publishWorkspace).toHaveBeenCalledWith(WORKSPACE);
  });

  it('says so when another account already has the workspace id', async () => {
    const user = userEvent.setup();
    const { api } = await renderApp(`/w/${WORKSPACE}`, { ...SIGNED_OUT, user: ADA });
    api.publishWorkspace.mockRejectedValueOnce(new AccountApiError(409, 'workspace_taken'));
    const sync = await screen.findByRole('region', { name: 'Sync' });
    await user.click(within(sync).getByRole('button', { name: 'Publish to sync' }));
    expect(await within(sync).findByRole('alert')).toHaveTextContent('Another account');
  });

  it('opens the account panel, closes it with Escape, and signs out', async () => {
    const user = userEvent.setup();
    const { api } = await renderApp('/', { ...SIGNED_OUT, user: ADA });
    const button = await screen.findByRole('button', { name: 'Account: Ada Lovelace' });
    // With a sync server, the start page says sync works rather than "coming".
    expect(screen.getAllByText('Working with sync')).toHaveLength(2);
    expect(screen.queryByText('Coming with sync')).toBeNull();
    expect(button).toHaveAttribute('aria-expanded', 'false');
    await user.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('ada@example.test')).toBeVisible();
    await user.keyboard('{Escape}');
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(button).toHaveFocus();

    await user.click(button);
    await user.click(screen.getByRole('button', { name: 'Sign out' }));
    const header = screen.getByRole('banner');
    expect(await within(header).findByRole('link', { name: 'Sign in' })).toBeVisible();
    expect(api.signOut).toHaveBeenCalledTimes(1);
  });

  it('keeps the person signed in when sign-out can’t reach the server', async () => {
    const user = userEvent.setup();
    const { api } = await renderApp('/', { ...SIGNED_OUT, user: ADA });
    api.signOut.mockRejectedValueOnce(new AccountApiError(0, 'network'));
    await user.click(await screen.findByRole('button', { name: 'Account: Ada Lovelace' }));
    await user.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Can’t reach the sync server.');
    expect(screen.getByRole('button', { name: 'Account: Ada Lovelace' })).toBeVisible();
  });

  it('makes initials from up to two words', () => {
    expect(initials('Ada Lovelace')).toBe('AL');
    expect(initials('  ada  ')).toBe('A');
    expect(initials('Jean Paul Sartre')).toBe('JP');
    expect(initials('')).toBe('?');
  });
});

describe('deleting the account (D63)', () => {
  it('asks for the address, refuses a wrong one, then deletes and signs out', async () => {
    const user = userEvent.setup();
    const { api } = await renderApp('/', { ...SIGNED_OUT, user: ADA });
    await user.click(await screen.findByRole('button', { name: 'Account: Ada Lovelace' }));
    await user.click(screen.getByRole('button', { name: 'Delete account…' }));
    const form = screen.getByRole('form', { name: 'Delete your account?' });
    const field = within(form).getByLabelText('Type your email to confirm');
    expect(field).toHaveFocus();

    await user.type(field, 'someone@example.test');
    await user.click(within(form).getByRole('button', { name: 'Delete account' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Type your email address exactly');
    expect(api.deleteAccount).not.toHaveBeenCalled();

    await user.clear(field);
    await user.type(field, 'Ada@Example.test{Enter}');
    const header = screen.getByRole('banner');
    expect(await within(header).findByRole('link', { name: 'Sign in' })).toBeVisible();
    expect(api.deleteAccount).toHaveBeenCalledWith('Ada@Example.test');
  });

  it('keeps the account and says why when the server refuses', async () => {
    const user = userEvent.setup();
    const { api } = await renderApp('/', { ...SIGNED_OUT, user: ADA });
    api.deleteAccount.mockRejectedValueOnce(new AccountApiError(0, 'network'));
    await user.click(await screen.findByRole('button', { name: 'Account: Ada Lovelace' }));
    await user.click(screen.getByRole('button', { name: 'Delete account…' }));
    await user.type(screen.getByLabelText('Type your email to confirm'), 'ada@example.test');
    await user.click(screen.getByRole('button', { name: 'Delete account' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Can’t reach the sync server.');
    expect(screen.getByRole('button', { name: 'Account: Ada Lovelace' })).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('button', { name: 'Delete account…' })).toBeVisible();
  });
});
