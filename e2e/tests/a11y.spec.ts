import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { newDevice, signedUpDevice } from './account-helpers.ts';

// M7 box 6 (D61): axe on every route, dialog and state, in the light and the dark theme, with
// zero violations. Each check runs axe's WCAG 2.0, 2.1 and 2.2 A and AA rules on the whole page.
// Checks are soft, so one run lists every violation in every state.

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

/**
 * Runs axe on the page as it is now, once per colour scheme. Reduced motion is on so no element
 * is caught mid-transition (an entering item's opacity would read as low contrast).
 */
async function checkA11y(page: Page, state: string): Promise<void> {
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    // A colour transition, however short, reports its old value until the next frame.
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    );
    const results = await new AxeBuilder({ page }).withTags(TAGS).analyze();
    const found = results.violations.map(
      (v) =>
        `${v.id} (${v.impact ?? 'n/a'}): ${v.help}: ${v.nodes
          .slice(0, 3)
          .map((node) => `${node.target.join(' ')}: ${node.failureSummary ?? ''}`)
          .join(' | ')}`,
    );
    expect.soft(found, `axe violations: ${state}, ${colorScheme}`).toEqual([]);
  }
}

const editor = (page: Page) => page.getByRole('textbox', { name: 'Note content' });
const cards = (page: Page, name: string) =>
  page.getByRole('list', { name: `${name} cards` }).getByRole('listitem');

async function openMyNotes(page: Page): Promise<void> {
  await page.goto('/');
  await page.getByRole('link', { name: 'Open my notes' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Your notes' })).toBeVisible();
}

async function createNote(page: Page, title: string, text: string): Promise<void> {
  const before = page.url();
  await page.getByRole('button', { name: 'New note' }).click();
  await expect(page).not.toHaveURL(before);
  const titleField = page.getByRole('textbox', { name: 'Title' });
  await expect(titleField).toHaveValue('');
  await titleField.fill(title);
  await titleField.press('Enter');
  await page.keyboard.type(text);
}

test('public pages: start, privacy, accounts, a bad share link, not found', async ({ page }) => {
  // Eight pages, each checked twice.
  test.setTimeout(90_000);
  const pages: [string, RegExp | string][] = [
    ['/', 'Open my notes'],
    ['/privacy', /Privacy/],
    ['/sign-in', /Sign in/],
    ['/sign-up', /Create/],
    ['/verify-email', /./],
    ['/reset-password', /./],
    ['/s/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA', /./],
    ['/no-such-page', /./],
  ];
  for (const [path, text] of pages) {
    await page.goto(path);
    await expect(page.getByRole('main')).toContainText(text);
    // Pages that ask the server (a link check) settle into their final state first.
    await page.waitForLoadState('networkidle');
    await checkA11y(page, path);
  }
});

test('a wrong password: the sign-in error state', async ({ browser }) => {
  const page = await newDevice(browser);
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill('nobody@example.test');
  await page.getByLabel('Password').fill('not the password at all');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await checkA11y(page, 'sign-in error');
});

test('workspace, note editor, version history and search', async ({ page }) => {
  // The search palette loads the real model on WebAssembly.
  test.setTimeout(240_000);
  await openMyNotes(page);
  await checkA11y(page, 'empty workspace');

  await createNote(page, 'Garden plans', 'Plant the tomatoes after the last frost in May.');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Water the beans every second morning.');
  await expect(page.getByRole('toolbar', { name: 'Formatting' })).toBeVisible();
  await checkA11y(page, 'note editor');

  // Version history: the empty list, a named version, its preview, the restore confirmation.
  await page.getByRole('button', { name: 'History' }).click();
  const history = page.getByRole('dialog', { name: 'Version history' });
  await expect(history).toBeVisible();
  await checkA11y(page, 'history dialog');
  await history.getByRole('textbox', { name: 'Name this version' }).fill('First draft');
  await history.getByRole('button', { name: 'Save version' }).click();
  await expect(
    history.getByRole('list', { name: 'Versions' }).getByText('First draft'),
  ).toBeVisible();
  await history.getByRole('button', { name: /First draft/ }).click();
  await expect(history.getByRole('region', { name: 'Preview' })).toContainText('tomatoes');
  await checkA11y(page, 'history preview');
  await history.getByRole('button', { name: 'Restore this version' }).click();
  await expect(history.getByRole('button', { name: 'Restore', exact: true })).toBeVisible();
  await checkA11y(page, 'history restore confirmation');
  await history.getByRole('button', { name: 'Close' }).click();
  await expect(history).toBeHidden();

  // Search: the palette while the model loads, then with results and one selected.
  await editor(page).click();
  await page.keyboard.press('Control+k');
  const palette = page.getByRole('dialog', { name: 'Search notes' });
  const box = palette.getByRole('combobox', { name: 'Search notes by meaning' });
  await expect(box).toBeFocused();
  await checkA11y(page, 'search palette, starting');
  await box.fill('when should I plant vegetables?');
  await expect(palette.getByRole('option').first()).toBeVisible({ timeout: 150_000 });
  await box.press('ArrowDown');
  await checkA11y(page, 'search palette, results');
  await box.press('Escape');
  await expect(palette).toBeHidden();
});

test('board: empty, with cards, a card being moved and edited, and its history', async ({
  page,
}) => {
  // Five states, each checked twice: more than the 30 s default with four workers.
  test.setTimeout(90_000);
  await openMyNotes(page);
  await page.getByRole('button', { name: 'New board' }).click();
  await expect(page.getByRole('textbox', { name: 'Board title' })).toBeVisible();
  await checkA11y(page, 'empty board');

  await page.getByRole('textbox', { name: 'Board title' }).fill('Launch plan');
  await page.getByRole('button', { name: 'Add To do, Doing and Done' }).click();
  for (const title of ['Write tests', 'Ship it']) {
    const field = page.getByRole('textbox', { name: 'New card in To do' });
    await field.fill(title);
    await field.press('Enter');
    await expect(cards(page, 'To do').filter({ hasText: title })).toHaveCount(1);
  }
  await checkA11y(page, 'board with cards');

  // The keyboard path: a card picked up and moved, before it is dropped.
  await page.getByRole('button', { name: 'Move Ship it' }).focus();
  await page.keyboard.press('Space');
  await page.keyboard.press('ArrowRight');
  await checkA11y(page, 'card picked up');
  await page.keyboard.press('Space');
  await expect(cards(page, 'Doing')).toHaveText([/Ship it/]);

  await page.getByRole('button', { name: 'Edit Write tests' }).click();
  await expect(page.getByRole('textbox', { name: 'Card title' })).toBeFocused();
  await checkA11y(page, 'card being edited');
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'History' }).click();
  const history = page.getByRole('dialog', { name: 'Version history' });
  await history.getByRole('textbox', { name: 'Name this version' }).fill('Two cards');
  await history.getByRole('button', { name: 'Save version' }).click();
  await history.getByRole('button', { name: /Two cards/ }).click();
  await expect(history.getByRole('region', { name: 'Preview' })).toContainText('Write tests');
  await checkA11y(page, 'board history preview');
});

test('accounts and sharing: signed in, the share dialog, a link, and a read-only guest', async ({
  browser,
  request,
}) => {
  // Two browser contexts and an argon2 hash on a busy Windows PC.
  test.setTimeout(180_000);
  const owner = await signedUpDevice(browser, request, 'Ada Owner');
  await openMyNotes(owner);
  await createNote(owner, 'Team plan', 'Owner wrote this.');
  await checkA11y(owner, 'signed in, not published');
  // The avatar's initials are generated content now (D61): still drawn.
  const initials = await owner
    .getByRole('button', { name: 'Account: Ada Owner' })
    .locator('[data-initials]')
    .evaluate((avatar) => getComputedStyle(avatar, '::before').content);
  expect(initials).toBe('"AO"');

  await owner.getByRole('button', { name: 'Publish to sync' }).click();
  await expect(owner.getByText('Synced to your account')).toBeVisible();
  await owner.getByRole('button', { name: 'Account: Ada Owner' }).click();
  await checkA11y(owner, 'account menu open');
  await owner.keyboard.press('Escape');

  await owner.getByRole('button', { name: 'Share', exact: true }).click();
  const share = owner.getByRole('dialog', { name: 'Share this workspace' });
  await expect(share).toBeVisible();
  await checkA11y(owner, 'share dialog');
  await share.getByRole('radio', { name: 'View' }).check();
  await share.getByRole('button', { name: 'Create link' }).click();
  const field = share.getByRole('textbox', { name: 'New link (Can view, no expiry)' });
  await expect(field).toHaveValue(/\/s\/[A-Za-z0-9_-]{43}$/);
  await checkA11y(owner, 'share dialog with a link');
  const link = await field.inputValue();
  await share.getByRole('button', { name: 'Done' }).click();

  const guest = await newDevice(browser);
  await guest.goto(link);
  await expect(guest.getByRole('region', { name: 'Sync' })).toContainText('Can view');
  await guest
    .getByRole('navigation', { name: 'Notes' })
    .getByRole('link', { name: 'Team plan' })
    .click();
  await expect(editor(guest)).toContainText('Owner wrote this.');
  await checkA11y(guest, 'read-only note for a guest');
});

test('reduced motion turns transitions and animations off', async ({ page }) => {
  /** The longest transition and animation on the New note button, in seconds. */
  async function motion(): Promise<{ transition: number; animation: number }> {
    const button = page.getByRole('button', { name: 'New note' });
    return button.evaluate((element) => {
      const seconds = (list: string) => Math.max(...list.split(',').map((d) => parseFloat(d)));
      const style = getComputedStyle(element);
      return {
        transition: seconds(style.transitionDuration),
        animation: seconds(style.animationDuration),
      };
    });
  }

  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await openMyNotes(page);
  // The button presses with a 150 ms transition (D28)...
  expect((await motion()).transition).toBeGreaterThanOrEqual(0.15);

  // ...which reduced motion takes to nothing, along with every animation (styles.css; the same
  // rule turns view transitions off), so nothing moves when the system asks for less motion.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const reduced = await motion();
  expect(reduced.transition).toBeLessThan(0.001);
  expect(reduced.animation).toBeLessThan(0.001);
});

/**
 * What the focused element shows: an outline (from `:focus-visible`), or, for a place to type,
 * the text caret (the editor and the search field draw no outline, as WCAG allows for text entry).
 * Marks the element, so a full cycle of tab stops can be told apart from a repeat.
 */
async function focusIndicator(page: Page) {
  return page.evaluate(() => {
    const element = document.activeElement;
    if (!(element instanceof HTMLElement) || element === document.body) {
      return { kind: 'left the page', name: '', seen: true };
    }
    const seen = element.dataset['tabSeen'] === '1';
    element.dataset['tabSeen'] = '1';
    const style = getComputedStyle(element);
    const typing =
      element.isContentEditable ||
      element instanceof HTMLTextAreaElement ||
      (element instanceof HTMLInputElement &&
        !['button', 'checkbox', 'radio', 'submit'].includes(element.type));
    const outline = style.outlineStyle !== 'none' && Number.parseFloat(style.outlineWidth) >= 2;
    const label = element.getAttribute('aria-label') ?? element.textContent?.trim().slice(0, 40);
    return {
      kind: outline ? 'outline' : typing ? 'caret' : 'none',
      name: `${element.tagName.toLowerCase()} "${label ?? ''}"`,
      seen,
    };
  });
}

// A11Y.md, Keyboard: the two items that were manual (D67).
test('focus is visible on every tab stop, in both themes, and returns after dialogs', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await openMyNotes(page);
  await createNote(page, 'Focus check', 'Some text.');
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    for (const where of ['start page', 'note'] as const) {
      if (where === 'start page') {
        await page.goto('/');
        await expect(page.getByRole('link', { name: 'Open my notes' })).toBeVisible();
      } else {
        await page.getByRole('link', { name: 'Open my notes' }).click();
        await page
          .getByRole('navigation', { name: 'Notes' })
          .getByRole('link', { name: 'Focus check' })
          .click();
        await expect(page.getByRole('textbox', { name: 'Title' })).toHaveValue('Focus check');
      }
      await page.evaluate(() => {
        for (const element of document.querySelectorAll('[data-tab-seen]')) {
          element.removeAttribute('data-tab-seen');
        }
      });
      await page.locator('body').focus();
      let stops = 0;
      for (let press = 0; press < 60; press += 1) {
        await page.keyboard.press('Tab');
        const { kind, name, seen } = await focusIndicator(page);
        if (seen) break;
        stops += 1;
        expect.soft(kind, `${colorScheme}, ${where}: focus on ${name}`).not.toBe('none');
      }
      expect.soft(stops, `${colorScheme}, ${where}: tab stops checked`).toBeGreaterThan(5);
    }
  }

  // History: focus returns to its button.
  await page.getByRole('button', { name: 'History' }).click();
  await expect(page.getByRole('dialog', { name: 'Version history' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'History' })).toBeFocused();

  // Search, closed without a result: focus returns to the editor.
  await editor(page).click();
  await page.keyboard.press('Control+k');
  await expect(page.getByRole('combobox', { name: 'Search notes by meaning' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(editor(page)).toBeFocused();
});
