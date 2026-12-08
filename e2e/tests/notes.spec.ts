import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

// M1: a single user's notes survive a reload and an offline reload, with no server involved.

async function openMyNotes(page: Page): Promise<void> {
  await page.goto('/');
  await page.getByRole('link', { name: 'Open my notes' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Your notes' })).toBeVisible();
}

async function createNote(page: Page, title: string, body: string): Promise<void> {
  await page.getByRole('button', { name: 'New note' }).click();
  const titleField = page.getByRole('textbox', { name: 'Title' });
  await titleField.fill(title);
  await titleField.press('Enter');
  await page.keyboard.type(body);
}

/** Waits until the service worker controls the page, so the app shell is cached for offline use. */
async function waitForServiceWorker(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  // The page that registered the worker isn't controlled until the next load.
  await page.reload();
  await expect
    .poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null))
    .toBe(true);
}

const editor = (page: Page) => page.getByRole('textbox', { name: 'Note content' });

/**
 * A person pauses before reloading. IndexedDB writes each keystroke asynchronously, so a reload in
 * the same few milliseconds as the last keystroke can drop it (docs/ARCHITECTURE.md, Failure
 * handling); the tests model a pause rather than a reload mid-keystroke.
 */
async function settle(page: Page): Promise<void> {
  await page.waitForTimeout(400);
}

test('a note survives a reload', async ({ page }) => {
  await openMyNotes(page);
  await createNote(page, 'Shopping', 'Milk, eggs and bread');
  await expect(page.getByRole('navigation', { name: 'Notes' }).getByRole('link')).toHaveText(
    'Shopping',
  );

  await settle(page);
  await page.reload();
  await expect(editor(page)).toContainText('Milk, eggs and bread');
  await expect(page.getByRole('textbox', { name: 'Title' })).toHaveValue('Shopping');
});

test('the app and its notes load offline, and offline edits survive a reload', async ({
  page,
  context,
}) => {
  await openMyNotes(page);
  await waitForServiceWorker(page);
  await createNote(page, 'Trip', 'Passport');
  const noteUrl = page.url();
  await settle(page);

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('status').filter({ hasText: 'Offline' })).toBeVisible();
  await expect(editor(page)).toContainText('Passport');

  await editor(page).click();
  await page.keyboard.press('End');
  await page.keyboard.type(' and tickets');
  await settle(page);
  await page.reload();
  expect(page.url()).toBe(noteUrl);
  await expect(editor(page)).toContainText('Passport and tickets');
  await context.setOffline(false);
});

test('the whole flow works from the keyboard, without traps', async ({ page }) => {
  await page.goto('/');
  // The app renders after the page's load event: a Tab before that finds nothing to focus and
  // moves focus out of the page (this test failed that way twice under load).
  await expect(page.getByRole('link', { name: 'Open my notes' })).toBeVisible();
  // Skip link first, then the start page's link to the notes.
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused();
  const open = page.getByRole('link', { name: 'Open my notes' });
  for (let i = 0; i < 10 && !(await open.evaluate((el) => el === document.activeElement)); i++) {
    await page.keyboard.press('Tab');
  }
  await expect(open).toBeFocused();
  await page.keyboard.press('Enter');

  const newNote = page.getByRole('button', { name: 'New note' });
  await expect(newNote).toBeEnabled();
  await newNote.focus();
  await page.keyboard.press('Enter');
  // A new note puts the cursor in its title.
  await expect(page.getByRole('textbox', { name: 'Title' })).toBeFocused();
  await page.keyboard.type('Keyboard note');
  await page.keyboard.press('Enter');
  await expect(editor(page)).toBeFocused();
  await page.keyboard.type('Typed without a mouse');
  await expect(editor(page)).toContainText('Typed without a mouse');

  // No keyboard trap: Shift+Tab reaches the toolbar (one tab stop), arrow keys move inside it,
  // Tab returns to the editor, and Tab again leaves it.
  await page.keyboard.press('Shift+Tab');
  await expect(page.getByRole('button', { name: 'Bold' })).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('button', { name: 'Italic' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(editor(page)).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(editor(page)).not.toBeFocused();
});

test('the editor route has no axe-detectable accessibility violations', async ({ page }) => {
  await openMyNotes(page);
  await createNote(page, 'Checked', 'Some text to check');
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
});
