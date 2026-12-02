import { expect, test, type Browser, type Page } from '@playwright/test';

// M2: two people in one note see each other's typing, carets and avatars, through the sync server.

const editor = (page: Page) => page.getByRole('textbox', { name: 'Note content' });

async function newPerson(browser: Browser): Promise<Page> {
  // Separate contexts are separate people: their own IndexedDB, localStorage and identity.
  const context = await browser.newContext();
  return context.newPage();
}

async function identityName(page: Page): Promise<string> {
  return page.evaluate(() => {
    const raw = localStorage.getItem('knitpad:identity');
    return raw === null ? '' : (JSON.parse(raw) as { name: string }).name;
  });
}

test('two people in one note see each other’s typing, carets and avatars', async ({ browser }) => {
  // Two browser contexts at once: up to 27 s on a busy Windows PC, so more than the 30 s default.
  test.setTimeout(60_000);
  const a = await newPerson(browser);
  const b = await newPerson(browser);

  await a.goto('/');
  await a.getByRole('link', { name: 'Open my notes' }).click();
  await a.getByRole('button', { name: 'New note' }).click();
  await expect(a.getByRole('textbox', { name: 'Title' })).toBeFocused();
  await a.keyboard.type('Shared plan');
  await a.keyboard.press('Enter');
  await a.keyboard.type('Typed by A.');
  await expect(a.getByRole('status').filter({ hasText: 'All changes synced' })).toBeVisible();

  // B opens the same note by its URL: the workspace index and the note both sync down.
  await b.goto(a.url());
  await expect(editor(b)).toContainText('Typed by A.');
  await expect(b.getByRole('textbox', { name: 'Title' })).toHaveValue('Shared plan');

  await editor(b).click();
  await b.keyboard.press('End');
  await b.keyboard.type(' Reply from B.');
  await expect(editor(a)).toContainText('Typed by A. Reply from B.');

  // A sees B: an avatar in the people list and a caret labelled with B's name.
  const bName = await identityName(b);
  expect(bName).not.toBe('');
  const people = a.getByRole('list', { name: 'People in this note' });
  await expect(people.getByRole('img', { name: bName })).toBeVisible();
  await expect(a.locator('.kp-caret-label', { hasText: bName })).toBeVisible();

  // And the other way round.
  const aName = await identityName(a);
  await expect(
    b.getByRole('list', { name: 'People in this note' }).getByRole('img', { name: aName }),
  ).toBeVisible();
});
