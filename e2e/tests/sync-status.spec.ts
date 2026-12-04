import { expect, test } from '@playwright/test';
import { readNote } from './test-hook.ts';

// M3: the status pill counts changes made offline, and says when they have all synced.

test('the status pill counts offline changes, then reports them synced', async ({ browser }) => {
  // Two browser contexts and an offline round trip: allow more than the 30 s default.
  test.setTimeout(60_000);
  const context = await browser.newContext();
  const page = await context.newPage();
  const status = page.getByRole('status').filter({ hasText: /synced|Offline|Connecting/ });
  const editor = page.getByRole('textbox', { name: 'Note content' });

  await page.goto('/');
  await page.getByRole('link', { name: 'Open my notes' }).click();
  await page.getByRole('button', { name: 'New note' }).click();
  // Type only once the title has focus: keystrokes sent earlier go nowhere (D50).
  await expect(page.getByRole('textbox', { name: 'Title' })).toBeFocused();
  await page.keyboard.type('Train notes');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Online line.');
  await expect(status).toContainText('All changes synced');

  await context.setOffline(true);
  await editor.click();
  await page.keyboard.press('End');
  await page.keyboard.type(' Offline line.');
  await expect(status).toContainText(/Offline, \d+ changes? not synced/);

  await context.setOffline(false);
  await expect(status).toContainText('All changes synced', { timeout: 15_000 });

  // The offline edits reached the server: someone else opening the note sees them.
  const other = await (await browser.newContext()).newPage();
  await other.goto(page.url());
  await expect(other.getByRole('textbox', { name: 'Note content' })).toContainText(
    'Online line. Offline line.',
  );

  // Through the test hook (D44): both people hold the same document and the same set of changes.
  // Read both on every poll: opening the note may add changes of the other person's own.
  await expect
    .poll(async () => {
      const [mine, theirs] = await Promise.all([readNote(page), readNote(other)]);
      return JSON.stringify(mine) === JSON.stringify(theirs) ? mine.json.content : 'differs';
    })
    .toContain('Online line. Offline line.');
});
