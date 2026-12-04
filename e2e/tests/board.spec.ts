import { expect, test, type Browser, type Page } from '@playwright/test';

// M4 board (D49): pointer drag and drop, the keyboard path, persistence, and live sync of the
// board doc to a second person.

const column = (page: Page, name: string) => page.getByRole('region', { name });
const cards = (page: Page, name: string) =>
  page.getByRole('list', { name: `${name} cards` }).getByRole('listitem');

async function newPerson(browser: Browser): Promise<Page> {
  const context = await browser.newContext();
  return context.newPage();
}

async function addCard(page: Page, columnName: string, title: string): Promise<void> {
  await page.getByRole('textbox', { name: `New card in ${columnName}` }).fill(title);
  await page.getByRole('textbox', { name: `New card in ${columnName}` }).press('Enter');
  await expect(cards(page, columnName).filter({ hasText: title })).toHaveCount(1);
}

test('cards move by drag and drop and by keyboard, persist, and sync live', async ({ browser }) => {
  // Two browser contexts at once: more than the 30 s default on a busy Windows PC.
  test.setTimeout(90_000);
  const a = await newPerson(browser);
  await a.goto('/');
  await a.getByRole('link', { name: 'Open my notes' }).click();
  await a.getByRole('button', { name: 'New board' }).click();
  await a.getByRole('textbox', { name: 'Board title' }).fill('Launch plan');
  await a.getByRole('button', { name: 'Add To do, Doing and Done' }).click();
  for (const title of ['Write tests', 'Ship it', 'Tell people']) await addCard(a, 'To do', title);
  await expect(cards(a, 'To do')).toHaveText([/Write tests/, /Ship it/, /Tell people/]);

  // A second person opens the board by its URL (sync specs use dev grant tokens, D48).
  const b = await newPerson(browser);
  await b.goto(a.url());
  await expect(cards(b, 'To do')).toHaveText([/Write tests/, /Ship it/, /Tell people/]);

  // Pointer: drag a card onto the empty Doing column, then onto the top half of a card.
  await cards(a, 'To do')
    .filter({ hasText: 'Write tests' })
    .dragTo(a.getByRole('list', { name: 'Doing cards' }));
  await expect(cards(a, 'Doing')).toHaveText([/Write tests/]);
  const target = cards(a, 'To do').filter({ hasText: 'Ship it' });
  await cards(a, 'To do')
    .filter({ hasText: 'Tell people' })
    .dragTo(target, { targetPosition: { x: 40, y: 4 } });
  await expect(cards(a, 'To do')).toHaveText([/Tell people/, /Ship it/]);

  // Keyboard: Space picks up, arrows move, Space drops; announced in the live region.
  await a.getByRole('button', { name: 'Move Ship it' }).focus();
  await a.keyboard.press('Space');
  await a.keyboard.press('ArrowRight');
  await a.keyboard.press('ArrowRight');
  await a.keyboard.press('Space');
  await expect(a.getByText('Dropped Ship it in column Done, position 1 of 1.')).toBeAttached();
  await expect(cards(a, 'Done')).toHaveText([/Ship it/]);

  // B saw every move live.
  await expect(cards(b, 'To do')).toHaveText([/Tell people/]);
  await expect(cards(b, 'Doing')).toHaveText([/Write tests/]);
  await expect(cards(b, 'Done')).toHaveText([/Ship it/]);
  await expect(b.getByRole('navigation', { name: 'Boards' }).getByRole('link')).toHaveText(
    'Launch plan',
  );

  // And it is all still there after a reload.
  await a.reload();
  await expect(column(a, 'Done')).toBeVisible();
  await expect(cards(a, 'Done')).toHaveText([/Ship it/]);
  await expect(cards(a, 'To do')).toHaveText([/Tell people/]);

  for (const page of [a, b]) await page.context().close();
});
