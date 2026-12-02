import { expect, test } from '@playwright/test';

// M3: the status pill counts changes made offline, and says when they have all synced.

test('the status pill counts offline changes, then reports them synced', async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  const status = page.getByRole('status').filter({ hasText: /synced|Offline|Connecting/ });
  const editor = page.getByRole('textbox', { name: 'Note content' });

  await page.goto('/');
  await page.getByRole('link', { name: 'Open my notes' }).click();
  await page.getByRole('button', { name: 'New note' }).click();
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
});
