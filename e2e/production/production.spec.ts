import { mkdirSync, writeFileSync } from 'node:fs';
import { cpus, platform, release, totalmem } from 'node:os';
import { resolve } from 'node:path';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { PRODUCTION_SYNC_URL, PRODUCTION_WEB_URL } from './urls.ts';

// The production smoke (PLAN M8, D64): the deployed web app and sync server, through the real UI.
// The sync specs in tests/ can't run here: they use dev grant tokens, which production refuses.
// A throwaway account signs in on two devices, which sync live and converge after offline edits;
// then the account deletes itself (D63). Make one with the bench-account CLI on the server, or by
// signing up on the site, and pass it in KNITPAD_BENCH_EMAIL and KNITPAD_BENCH_PASSWORD.

const EMAIL = process.env['KNITPAD_BENCH_EMAIL'] ?? '';
const PASSWORD = process.env['KNITPAD_BENCH_PASSWORD'] ?? '';
const SAMPLES = 40;

const editor = (page: Page) => page.getByRole('textbox', { name: 'Note content' });
const pill = (page: Page) => page.getByRole('status').filter({ hasText: /synced|Online|Offline/ });

/**
 * The note's text without other people's carets: each editor draws the other device's caret, with
 * its name, inside the text (`.kp-caret`), so raw text never matches between two devices.
 */
const noteText = (page: Page) =>
  page.evaluate(() => {
    const content = document.querySelector('[aria-label="Note content"]')?.cloneNode(true);
    if (!(content instanceof HTMLElement)) return null;
    for (const caret of content.querySelectorAll('.kp-caret')) caret.remove();
    return content.textContent;
  });

function percentile(sorted: number[], p: number): number {
  const index = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, index)] ?? Number.NaN;
}

test('the site and the sync server answer', async ({ page, request }) => {
  const health = await request.get(`${PRODUCTION_SYNC_URL}/health`, { timeout: 30_000 });
  expect(health.status()).toBe(200);
  expect(await health.json()).toMatchObject({ status: 'ok', service: 'knitpad-sync' });

  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'knitpad' })).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused();
  const href = await page.locator('link[rel="manifest"]').getAttribute('href');
  const manifest = await request.get(new URL(href ?? '', page.url()).toString());
  expect(await manifest.json()).toMatchObject({ name: 'knitpad', display: 'standalone' });
});

async function signedIn(browser: Browser): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(EMAIL);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('button', { name: /^Account: / })).toBeVisible();
  return page;
}

test('two devices sync live and converge after offline edits, then the account is deleted', async ({
  browser,
}) => {
  test.skip(
    EMAIL === '' || PASSWORD === '',
    'needs KNITPAD_BENCH_EMAIL and KNITPAD_BENCH_PASSWORD',
  );
  test.setTimeout(300_000);

  // Device A writes a note and publishes its workspace.
  const a = await signedIn(browser);
  await a.goto('/');
  await a.getByRole('link', { name: 'Open my notes' }).click();
  await a.getByRole('button', { name: 'New note' }).click();
  await expect(a.getByRole('textbox', { name: 'Title' })).toBeFocused();
  await a.keyboard.type('Production smoke');
  await a.keyboard.press('Enter');
  await a.keyboard.type('Written on device A.');
  await a.getByRole('button', { name: 'Publish to sync' }).click();
  await expect(a.getByText('Synced to your account')).toBeVisible();
  await expect(pill(a)).toHaveText(/All changes synced/, { timeout: 30_000 });

  // Device B signs in and opens the same note, which it can only get from the server. By its URL:
  // an account left over from an earlier run can own several workspaces called "My notes".
  const noteUrl = a.url();
  const b = await signedIn(browser);
  await b.goto(noteUrl);
  await expect(editor(b)).toContainText('Written on device A.', { timeout: 30_000 });

  // Live latency, A to B through the server: from the runner's clock, so each sample includes
  // Playwright's own round trips to both browsers (a few milliseconds).
  await editor(a).click();
  await a.keyboard.press('End');
  const samples: number[] = [];
  for (let i = 0; i < SAMPLES; i += 1) {
    const marker = ` m${String(i)}x`;
    const start = performance.now();
    await a.keyboard.insertText(marker);
    await b.waitForFunction(
      (text) =>
        document.querySelector('[aria-label="Note content"]')?.textContent?.includes(text) === true,
      marker,
      { polling: 'raf', timeout: 15_000 },
    );
    samples.push(performance.now() - start);
  }

  // Both offline: each changes the same paragraph; back online, both copies end identical.
  await a.context().setOffline(true);
  await b.context().setOffline(true);
  await a.keyboard.press('Home');
  await a.keyboard.type('A offline. ');
  await editor(b).click();
  await b.keyboard.press('End');
  await b.keyboard.type(' B offline.');
  await a.context().setOffline(false);
  await b.context().setOffline(false);
  await expect
    .poll(
      async () => {
        const [left, right] = [await noteText(a), await noteText(b)];
        return left === right && left?.includes('A offline.') && left.includes('B offline.');
      },
      { timeout: 60_000 },
    )
    .toBe(true);

  // A deletes the account; B, signed in elsewhere, is signed out by the server.
  await a.getByRole('button', { name: /^Account: / }).click();
  await a.getByRole('button', { name: 'Delete account…' }).click();
  await a.getByLabel('Type your email to confirm').fill(EMAIL);
  await a.getByRole('button', { name: 'Delete account', exact: true }).click();
  await expect(a.getByRole('banner').getByRole('link', { name: 'Sign in' })).toBeVisible({
    timeout: 30_000,
  });
  await expect(b.getByRole('banner').getByRole('link', { name: 'Sign in' })).toBeVisible({
    timeout: 30_000,
  });

  const sorted = [...samples].sort((x, y) => x - y);
  const round = (value: number) => Math.round(value * 10) / 10;
  const result = {
    benchmark: 'sync-latency-production',
    date: new Date().toISOString(),
    what: 'Browser A types a short marker; time until browser B shows it, via the deployed server',
    web: PRODUCTION_WEB_URL,
    sync: PRODUCTION_SYNC_URL,
    server: 'Fly.io, one shared-cpu-1x machine (256 MB) in iad (Ashburn, Virginia)',
    samples: samples.map(round),
    ms: {
      p50: round(percentile(sorted, 50)),
      p95: round(percentile(sorted, 95)),
      min: round(sorted[0] ?? Number.NaN),
      max: round(sorted.at(-1) ?? Number.NaN),
    },
    machine: {
      os: `${platform()} ${release()}`,
      cpu: cpus()[0]?.model ?? 'unknown',
      cores: cpus().length,
      memoryGb: Math.round(totalmem() / 1024 ** 3),
      browser: `Chromium ${browser.version()}`,
    },
  };
  const out = resolve(import.meta.dirname, '..', '..', 'bench', 'results');
  mkdirSync(out, { recursive: true });
  writeFileSync(
    resolve(out, `sync-latency-production-${result.date.slice(0, 10)}.json`),
    `${JSON.stringify(result, null, 2)}\n`,
  );
  for (const page of [a, b]) await page.context().close();
});
