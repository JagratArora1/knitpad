import { expect, test, type Page } from '@playwright/test';
import { SYNC_BROWSER_WS_URL } from '../env.ts';

// M6 boxes 4 and 5 (D58): the Ctrl+K palette finds notes by meaning with the real model, opens
// the note at the matching block, sends nothing about the notes or the query anywhere but the
// sync server it already syncs with, and keeps working offline once the model is cached.

async function openMyNotes(page: Page): Promise<void> {
  await page.goto('/');
  await page.getByRole('link', { name: 'Open my notes' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Your notes' })).toBeVisible();
}

/** Waits until the service worker controls the page (notes.spec.ts does the same). */
async function waitForServiceWorker(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await expect
    .poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null))
    .toBe(true);
}

async function createNote(page: Page, title: string, paragraphs: string[]): Promise<void> {
  const before = page.url();
  await page.getByRole('button', { name: 'New note' }).click();
  // The previous note's title field stays on the page during the view transition: wait for the
  // new note's empty one, or the title would rename the previous note.
  await expect(page).not.toHaveURL(before);
  const titleField = page.getByRole('textbox', { name: 'Title' });
  await expect(titleField).toHaveValue('');
  await titleField.fill(title);
  await titleField.press('Enter');
  for (const [i, text] of paragraphs.entries()) {
    if (i > 0) await page.keyboard.press('Enter');
    await page.keyboard.type(text);
  }
  // IndexedDB writes each keystroke asynchronously (notes.spec.ts, settle).
  await page.waitForTimeout(400);
}

async function search(page: Page, query: string) {
  await page.keyboard.press('Control+k');
  const dialog = page.getByRole('dialog', { name: 'Search notes' });
  const box = dialog.getByRole('combobox', { name: 'Search notes by meaning' });
  await expect(box).toBeFocused();
  await box.fill(query);
  return { dialog, box };
}

// Words that appear only in the notes, and the queries: none may leave the device.
const LAUNCH = 'The launch review moved to Thursday afternoon in the Zanzibar room.';
const ERRANDS = 'Pick up oat milk, coffee beans and sourdough bread.';
const QUERY = 'when is the launch review meeting?';
const OFFLINE_QUERY = 'groceries to buy on the way home';
const PRIVATE = ['Zanzibar', 'sourdough', QUERY, OFFLINE_QUERY];

test('search finds a note by meaning, opens it at the block, sends nothing, works offline', async ({
  page,
  context,
}) => {
  // The model loads twice on WebAssembly (online, then offline after a reload).
  test.setTimeout(240_000);
  const sent: string[] = [];
  context.on('request', (request) => {
    sent.push(request.url(), request.postData() ?? '');
  });
  const sockets: string[] = [];
  const frames: string[] = [];
  page.on('websocket', (socket) => {
    sockets.push(socket.url());
    socket.on('framesent', (frame) => {
      frames.push(typeof frame.payload === 'string' ? frame.payload : frame.payload.toString());
    });
  });

  await openMyNotes(page);
  await waitForServiceWorker(page);
  await createNote(page, 'Weekly plans', [
    'Agenda for the week.',
    LAUNCH,
    'The sync server needs a load test with two hundred clients.',
  ]);
  await createNote(page, 'Errands', [ERRANDS]);

  const { dialog, box } = await search(page, QUERY);
  const launch = dialog.getByRole('option').filter({ hasText: 'Zanzibar' });
  // The first search downloads and starts the model, then indexes both notes.
  await expect(launch).toBeVisible({ timeout: 150_000 });
  await expect(dialog.getByRole('option').first()).toContainText('Zanzibar');
  await box.press('ArrowDown');
  await expect(launch).toHaveAttribute('aria-selected', 'true');
  await box.press('Enter');

  await expect(dialog).toBeHidden();
  await expect(page.getByRole('textbox', { name: 'Title' })).toHaveValue('Weekly plans');
  const lit = page.locator('.note-content .kp-search-hit');
  await expect(lit).toHaveText(LAUNCH);
  await expect(page.getByRole('textbox', { name: 'Note content' })).toBeFocused();
  await expect(page).not.toHaveURL(/block=/);

  // Offline: the app, the model and the index all come from this device.
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('textbox', { name: 'Title' })).toHaveValue('Weekly plans');
  const offline = await search(page, OFFLINE_QUERY);
  await expect(offline.dialog.getByRole('option').first()).toContainText('sourdough', {
    timeout: 90_000,
  });
  await context.setOffline(false);

  // Privacy (PLAN M6 box 5): no request carries note text or a query, in its address or body.
  // Note text does travel to the sync server, as every edit does; the queries never do, and no
  // other socket is opened.
  expect(sent.length).toBeGreaterThan(0);
  for (const text of sent) {
    for (const secret of PRIVATE) {
      expect(text).not.toContain(secret);
      expect(text).not.toContain(encodeURIComponent(secret));
    }
  }
  expect(sockets.every((url) => url.startsWith(SYNC_BROWSER_WS_URL))).toBe(true);
  for (const frame of frames) {
    expect(frame).not.toContain(QUERY);
    expect(frame).not.toContain(OFFLINE_QUERY);
  }
});
