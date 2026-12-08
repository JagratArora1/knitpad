import { expect, test, type Browser, type Page } from '@playwright/test';

// M5 acceptance (D55): restoring a version on one client updates every connected client, and undo
// reverts the restore. Once for a note (the editor's undo) and once for a board (the board's).

const editor = (page: Page) => page.getByRole('textbox', { name: 'Note content' });
const cards = (page: Page, name: string) =>
  page.getByRole('list', { name: `${name} cards` }).getByRole('listitem');

async function newPerson(browser: Browser): Promise<Page> {
  const context = await browser.newContext();
  return context.newPage();
}

/** Opens History, names the current state, and closes the dialog again. */
async function nameVersion(page: Page, label: string): Promise<void> {
  await page.getByRole('button', { name: 'History' }).click();
  const dialog = page.getByRole('dialog', { name: 'Version history' });
  await dialog.getByRole('textbox', { name: 'Name this version' }).fill(label);
  await dialog.getByRole('button', { name: 'Save version' }).click();
  await expect(dialog.getByRole('list', { name: 'Versions' }).getByText(label)).toBeVisible();
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(dialog).toBeHidden();
}

/** Opens History, previews the version named `label`, checks it shows `text`, and restores it. */
async function restoreVersion(page: Page, label: string, text: RegExp): Promise<void> {
  await page.getByRole('button', { name: 'History' }).click();
  const dialog = page.getByRole('dialog', { name: 'Version history' });
  await dialog.getByRole('button', { name: new RegExp(label) }).click();
  await expect(dialog.getByRole('region', { name: 'Preview' })).toContainText(text);
  await dialog.getByRole('button', { name: 'Restore this version' }).click();
  await dialog.getByRole('button', { name: 'Restore', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText('Version restored. Undo takes it back.')).toBeVisible();
}

test('a restored note version reaches everyone, and undo takes it back', async ({ browser }) => {
  // Two browser contexts at once: more than the 30 s default on a busy Windows PC.
  test.setTimeout(90_000);
  const a = await newPerson(browser);
  await a.goto('/');
  await a.getByRole('link', { name: 'Open my notes' }).click();
  await a.getByRole('button', { name: 'New note' }).click();
  await expect(a.getByRole('textbox', { name: 'Title' })).toBeFocused();
  await a.keyboard.type('Versioned plan');
  await a.keyboard.press('Enter');
  await a.keyboard.type('First draft.');
  await expect(a.getByRole('status').filter({ hasText: 'All changes synced' })).toBeVisible();
  await nameVersion(a, 'Draft one');

  await editor(a).click();
  await a.keyboard.press('Control+End');
  await a.keyboard.type(' Second thought.');
  const b = await newPerson(browser);
  await b.goto(a.url());
  await expect(editor(b)).toContainText('First draft. Second thought.');

  await restoreVersion(a, 'Draft one', /First draft\./);
  await expect(editor(a)).not.toContainText('Second thought');
  await expect(editor(b)).not.toContainText('Second thought');
  await expect(editor(b)).toContainText('First draft.');

  await a
    .getByRole('toolbar', { name: 'Formatting' })
    .getByRole('button', { name: 'Undo' })
    .click();
  await expect(editor(a)).toContainText('First draft. Second thought.');
  await expect(editor(b)).toContainText('First draft. Second thought.');
});

test('a restored board version reaches everyone, and undo takes it back', async ({ browser }) => {
  test.setTimeout(90_000);
  const a = await newPerson(browser);
  await a.goto('/');
  await a.getByRole('link', { name: 'Open my notes' }).click();
  await a.getByRole('button', { name: 'New board' }).click();
  await a.getByRole('textbox', { name: 'Board title' }).fill('Versioned board');
  await a.getByRole('button', { name: 'Add To do, Doing and Done' }).click();
  const newCard = a.getByRole('textbox', { name: 'New card in To do' });
  await newCard.fill('Keep me');
  await newCard.press('Enter');
  await expect(cards(a, 'To do')).toHaveText([/Keep me/]);
  await expect(a.getByRole('status').filter({ hasText: 'All changes synced' })).toBeVisible();
  await nameVersion(a, 'One card');

  await newCard.fill('Added later');
  await newCard.press('Enter');
  const b = await newPerson(browser);
  await b.goto(a.url());
  await expect(cards(b, 'To do')).toHaveText([/Keep me/, /Added later/]);

  await restoreVersion(a, 'One card', /Keep me/);
  await expect(cards(a, 'To do')).toHaveText([/Keep me/]);
  await expect(cards(b, 'To do')).toHaveText([/Keep me/]);

  await a
    .getByRole('group', { name: 'Undo and redo' })
    .getByRole('button', { name: 'Undo' })
    .click();
  await expect(cards(a, 'To do')).toHaveText([/Keep me/, /Added later/]);
  await expect(cards(b, 'To do')).toHaveText([/Keep me/, /Added later/]);
});
