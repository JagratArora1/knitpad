import { expect, type APIRequestContext, type Browser, type Page } from '@playwright/test';
import { SYNC_HTTP_URL } from '../env.ts';

// Helpers for specs that use accounts (M4, D48): devices that follow the real sync rules instead
// of the dev grant tokens, and the dev outbox the e2e sync server keeps its emails in.

export const PASSWORD = 'correct horse battery staple';

/** A browser context that uses accounts (main.tsx reads this flag in e2e builds only). */
export async function newDevice(browser: Browser): Promise<Page> {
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

/** An address no other run or spec uses. */
export function uniqueEmail(): string {
  return `e2e-${String(Date.now())}-${String(Math.floor(Math.random() * 1e6))}@example.test`;
}

/** The newest link the sync server's dev outbox holds for `email`. */
export async function emailedLink(request: APIRequestContext, email: string): Promise<string> {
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

/** A new device on which `name` signs up and confirms by the emailed link; it ends signed in. */
export async function signedUpDevice(
  browser: Browser,
  request: APIRequestContext,
  name: string,
): Promise<Page> {
  const email = uniqueEmail();
  const page = await newDevice(browser);
  await page.goto('/sign-up');
  await page.getByLabel('Name').fill(name);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Check your email' })).toBeVisible();
  await page.goto(await emailedLink(request, email));
  await expect(page.getByRole('button', { name: `Account: ${name}` })).toBeVisible();
  return page;
}
