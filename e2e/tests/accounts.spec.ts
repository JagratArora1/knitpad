import { expect, test, type APIRequestContext, type Browser, type Page } from '@playwright/test';
import { SYNC_HTTP_URL } from '../env.ts';

// M4 (D48): accounts through the real rules, not the dev grant tokens the sync specs use. One
// person signs up, confirms by email, writes a note and publishes the workspace; on a second
// device they sign in and find it, live; someone signed out gets nothing from the server.

const PASSWORD = 'correct horse battery staple';
const editor = (page: Page) => page.getByRole('textbox', { name: 'Note content' });
const pill = (page: Page) => page.getByRole('status').filter({ hasText: /synced|Online|Offline/ });

/** A browser context that uses accounts (main.tsx reads this flag in e2e builds only). */
async function newDevice(browser: Browser): Promise<Page> {
  const context = await browser.newContext();
  await context.addInitScript(() => {
    try {
      localStorage.setItem('knitpad:test-accounts', '1');
    } catch {
      // about:blank has no storage; the app's own pages do.
    }
  });
  return context.newPage();
}

/** The newest link the sync server's dev outbox holds for `email`. */
async function emailedLink(request: APIRequestContext, email: string): Promise<string> {
  let link: string | undefined;
  await expect
    .poll(async () => {
      const response = await request.get(`${SYNC_HTTP_URL}/dev/outbox`);
      const { messages } = (await response.json()) as { messages: { to: string; text: string }[] };
      const mail = messages.filter((message) => message.to === email).at(-1);
      link = /https?:\/\/\S+\?token=[A-Za-z0-9_-]{43}/.exec(mail?.text ?? '')?.[0];
      return link;
    })
    .toBeTruthy();
  return link ?? '';
}

test('sign up, confirm, publish, and find the workspace on another device', async ({
  browser,
  request,
}) => {
  // Three browser contexts and an argon2 hash per sign-in: more than the 30 s default.
  test.setTimeout(90_000);
  const email = `e2e-${String(Date.now())}-${String(Math.floor(Math.random() * 1e6))}@example.test`;

  // Device A signs up and confirms by the emailed link.
  const a = await newDevice(browser);
  await a.goto('/sign-up');
  await a.getByLabel('Name').fill('Ada E2E');
  await a.getByLabel('Email').fill(email);
  await a.getByLabel('Password').fill(PASSWORD);
  await a.getByRole('button', { name: 'Create account' }).click();
  await expect(a.getByRole('heading', { level: 1, name: 'Check your email' })).toBeVisible();
  await a.goto(await emailedLink(request, email));
  await expect(a.getByRole('heading', { level: 1, name: 'You’re in' })).toBeVisible();
  await expect(a.getByRole('button', { name: 'Account: Ada E2E' })).toBeVisible();
  // The token is gone from the address bar.
  expect(new URL(a.url()).search).toBe('');

  // A writes a note in this device's workspace: local until it is published.
  await a.goto('/');
  await a.getByRole('link', { name: 'Open my notes' }).click();
  await a.getByRole('button', { name: 'New note' }).click();
  await expect(a.getByRole('textbox', { name: 'Title' })).toBeFocused();
  await a.keyboard.type('Synced plan');
  await a.keyboard.press('Enter');
  await a.keyboard.type('Written on device A.');
  await expect(pill(a)).toHaveText(/Online/);
  const noteUrl = a.url();

  await a.getByRole('button', { name: 'Publish to sync' }).click();
  await expect(a.getByText('Synced to your account')).toBeVisible();
  // The open note starts syncing without a reload, and uploads what was written offline-first.
  await expect(pill(a)).toHaveText(/All changes synced/);

  // Device B signs in with the password and finds the workspace on the start page.
  const b = await newDevice(browser);
  await b.goto('/sign-in');
  await b.getByLabel('Email').fill(email);
  await b.getByLabel('Password').fill(PASSWORD);
  await b.getByRole('button', { name: 'Sign in' }).click();
  await expect(b.getByRole('button', { name: 'Account: Ada E2E' })).toBeVisible();
  const synced = b.getByRole('region', { name: 'Your synced workspaces' });
  await synced.getByRole('link', { name: 'My notes', exact: true }).click();
  await b
    .getByRole('navigation', { name: 'Notes' })
    .getByRole('link', { name: 'Synced plan' })
    .click();
  await expect(editor(b)).toContainText('Written on device A.');

  // Live both ways.
  await editor(b).click();
  await b.keyboard.press('End');
  await b.keyboard.type(' And on device B.');
  await expect(editor(a)).toContainText('Written on device A. And on device B.');

  // Someone signed out who has the URL gets nothing: the workspace stays local and empty.
  const stranger = await newDevice(browser);
  await stranger.goto(noteUrl);
  await expect(
    stranger.getByRole('region', { name: 'Sync' }).getByRole('link', { name: 'Sign in to sync' }),
  ).toBeVisible();
  await expect(stranger.getByRole('heading', { level: 1, name: 'Note not found' })).toBeVisible();
  await expect(stranger.getByText('No notes yet.')).toBeVisible();

  for (const page of [a, b, stranger]) await page.context().close();
});

test('a wrong password is refused without saying which part was wrong', async ({ browser }) => {
  const page = await newDevice(browser);
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill('nobody@example.test');
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert')).toHaveText(/don’t match an account/);
  await page.context().close();
});
