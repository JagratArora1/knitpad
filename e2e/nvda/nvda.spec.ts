import { mkdirSync, writeFileSync } from 'node:fs';
import { cpus, platform, release } from 'node:os';
import { resolve } from 'node:path';
import { expect } from '@playwright/test';
import { PRODUCTION_SYNC_URL, PRODUCTION_WEB_URL } from '../production/urls.ts';
import { test } from './fixtures.ts';

// The NVDA pass (docs/A11Y.md, PLAN M7, D67): the checklist in A11Y.md, heard by NVDA itself.
// Guidepup records what NVDA says around each action. Structure (landmarks, lists, regions) is
// checked through what NVDA announces when focus enters it, as it does for a keyboard user; browse
// keys are used only where nothing is focusable. The run keeps going past a miss (soft
// expectations) and writes everything NVDA said to bench/results after every action, so even a
// partial run leaves its evidence. The share and view-only steps need an account
// (KNITPAD_BENCH_EMAIL, KNITPAD_BENCH_PASSWORD), deleted at the end.

const EMAIL = process.env['KNITPAD_BENCH_EMAIL'] ?? '';
const PASSWORD = process.env['KNITPAD_BENCH_PASSWORD'] ?? '';

type Heard = { item: string; action: string; said: string[] };

test.afterAll(async ({ playwright }) => {
  if (EMAIL === '' || PASSWORD === '') return;
  const api = await playwright.request.newContext({
    baseURL: PRODUCTION_SYNC_URL,
    extraHTTPHeaders: { origin: PRODUCTION_WEB_URL },
  });
  const signIn = await api.post('/auth/sign-in', { data: { email: EMAIL, password: PASSWORD } });
  if (signIn.status() !== 401) {
    expect(signIn.status()).toBe(200);
    const deleted = await api.post('/auth/delete-account', { data: { confirmEmail: EMAIL } });
    expect(deleted.status()).toBe(204);
  }
  await api.dispose();
});

test('NVDA reads the checklist in docs/A11Y.md', async ({
  page,
  context,
  browser,
  nvda,
  toPage,
}) => {
  test.skip(
    EMAIL === '' || PASSWORD === '',
    'needs KNITPAD_BENCH_EMAIL and KNITPAD_BENCH_PASSWORD',
  );
  test.setTimeout(25 * 60_000);
  const keys = nvda.keyboardCommands;
  const heard: Heard[] = [];
  const started = new Date().toISOString();
  const out = resolve(import.meta.dirname, '..', '..', 'bench', 'results');
  mkdirSync(out, { recursive: true });
  const record = (entry: Heard) => {
    heard.push(entry);
    writeFileSync(
      resolve(out, `nvda-${started.slice(0, 10)}.json`),
      `${JSON.stringify(
        {
          check: 'nvda-pass',
          date: started,
          what: 'docs/A11Y.md, "Screen reader: NVDA on Windows": what NVDA said around each action, recorded by Guidepup',
          web: PRODUCTION_WEB_URL,
          nvda: 'NVDA 2026.3 (Guidepup build 0.2.1-2026.3), its default settings, browse mode',
          browser: `Chromium ${browser.version()}`,
          machine: { os: `${platform()} ${release()}`, cpu: cpus()[0]?.model ?? 'unknown' },
          heard,
        },
        null,
        2,
      )}\n`,
    );
  };

  /** Runs an action and records everything NVDA says while it runs and just after. */
  async function hear(item: string, action: string, run: () => Promise<unknown>, settle = 700) {
    await nvda.clearSpokenPhraseLog();
    await nvda.capture(
      async () => {
        await run();
        await new Promise((done) => setTimeout(done, settle));
      },
      { capture: true },
    );
    const said = [...(await nvda.spokenPhraseLog())];
    record({ item, action, said });
    return said.join(' | ');
  }
  /** Moves NVDA's browse cursor with one of its own commands, recording what it says. */
  async function browse(
    item: string,
    action: string,
    command: (typeof keys)[keyof typeof keys],
    times = 1,
  ) {
    await nvda.clearSpokenPhraseLog();
    for (let i = 0; i < times; i += 1) await nvda.perform(command);
    const said = [...(await nvda.spokenPhraseLog())];
    record({ item, action, said });
    return said.join(' | ');
  }
  /** Presses a key through NVDA, as a user would, recording what it says. */
  async function press(item: string, action: string, key: string) {
    await nvda.clearSpokenPhraseLog();
    await nvda.press(key);
    await new Promise((done) => setTimeout(done, 500));
    const said = [...(await nvda.spokenPhraseLog())];
    record({ item, action, said });
    return said.join(' | ');
  }
  const soft = (item: string, text: string, ...expected: RegExp[]) => {
    for (const pattern of expected) {
      expect.soft(text, `${item}: ${String(pattern)}`).toMatch(pattern);
    }
  };

  await test.step('1. Start page', async () => {
    await page.goto('/', { waitUntil: 'load' });
    await page.getByRole('heading', { level: 1, name: 'knitpad' }).waitFor();
    await toPage(page);
    soft(
      'start',
      await browse('Start page', 'next level-1 heading (H key)', keys.moveToNextHeadingLevel1),
      /knitpad, heading, level 1/i,
    );
    soft(
      'start',
      // That it is the first stop for Tab is checked by the keyboard tests (A11Y.md, Keyboard).
      // From another control: Guidepup's move into the page can leave focus on the skip link.
      await hear('Start page', 'focus the skip link', async () => {
        await page.getByRole('link', { name: 'Open my notes' }).focus();
        await page.getByRole('link', { name: 'Skip to content' }).focus();
      }),
      /Skip to content/i,
      /link/i,
    );
    soft(
      'start',
      await hear('Start page', 'focus "Open my notes"', () =>
        page.getByRole('link', { name: 'Open my notes' }).focus(),
      ),
      /Open my notes/i,
      /link/i,
    );
  });

  await test.step('2 and 3. Workspace and a new note', async () => {
    await hear(
      'Workspace',
      'Enter on "Open my notes"',
      async () => {
        await page.keyboard.press('Enter');
        await page.getByRole('heading', { level: 1, name: 'Your notes' }).waitFor();
      },
      1_500,
    );
    soft(
      'new note',
      await hear('New note', 'Enter on "New note"', async () => {
        await page.getByRole('button', { name: 'New note' }).focus();
        await page.keyboard.press('Enter');
        await expect(page.getByRole('textbox', { name: 'Title' })).toBeFocused();
      }),
      /Title/,
      /edit/i,
    );
    await page.keyboard.type('Trip plan');
    soft(
      'new note',
      await hear('New note', 'Enter in the title', () => page.keyboard.press('Enter')),
      /Note content/,
      /edit/i,
      /multi ?line/i,
    );
    await page.keyboard.type('Flights land Friday at 9:40.');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Where we stay: a flat in Alfama.');
    await page.waitForTimeout(600);
    soft(
      'workspace',
      await hear('Workspace', 'focus the note link in the sidebar', () =>
        page
          .getByRole('navigation', { name: 'Notes' })
          .getByRole('link', { name: 'Trip plan' })
          .focus(),
      ),
      /Notes, navigation landmark/i,
      /Trip plan/,
      /current page/i,
    );
  });

  await test.step('4. Editor', async () => {
    // Line by line, with NVDA's own keystrokes (keys sent around NVDA aren't read).
    await page.getByText('Where we stay').click();
    await page.keyboard.press('End');
    soft(
      'editor',
      await press('Editor', 'Up arrow (previous line)', 'ArrowUp'),
      /Flights land Friday/,
    );
    soft('editor', await press('Editor', 'Down arrow (next line)', 'ArrowDown'), /Where we stay/);
    soft(
      'editor',
      await press('Editor', 'Control+Up arrow (previous paragraph)', 'Control+ArrowUp'),
      /Flights land Friday/,
    );
    const toolbar = page.getByRole('toolbar', { name: 'Formatting' });
    soft(
      'editor',
      await hear('Editor', 'focus the Bold button', () =>
        toolbar.getByRole('button', { name: 'Bold' }).focus(),
      ),
      /Formatting/i,
      /tool ?bar/i,
      /Bold/,
      /toggle button/i,
      /not pressed/i,
    );
    // Select the first line, make it bold, and leave it selected.
    await page.getByText('Flights land Friday').click();
    await page.keyboard.press('Home');
    await page.keyboard.press('Shift+End');
    await page.keyboard.press('Control+b');
    soft(
      'editor',
      await hear('Editor', 'Bold button with bold text selected', () =>
        toolbar.getByRole('button', { name: 'Bold' }).focus(),
      ),
      /Bold/,
      /(?<!not )pressed/i,
    );
  });

  await test.step('5. Sync status', async () => {
    soft(
      'status',
      await hear('Sync status', 'network off', () => context.setOffline(true), 2_500),
      /Offline/i,
    );
    await page.getByText('Where we stay').click();
    await page.keyboard.press('End');
    const typing = await hear(
      'Sync status',
      'typing 17 characters offline',
      () => page.keyboard.type(' Near the castle.', { delay: 100 }),
      1_500,
    );
    expect
      .soft((typing.match(/Offline/gi) ?? []).length, 'status: not announced on every keystroke')
      .toBeLessThanOrEqual(1);
    soft(
      'status',
      await hear('Sync status', 'network on', () => context.setOffline(false), 2_500),
      /Online|synced/i,
    );
  });

  await test.step('6. Board', async () => {
    await page.getByRole('button', { name: 'New board' }).click();
    await page.getByRole('textbox', { name: 'Board title' }).fill('Launch plan');
    await page.getByRole('button', { name: 'Add To do, Doing and Done' }).click();
    for (const title of ['Write tests', 'Ship it', 'Tell people']) {
      const field = page.getByRole('textbox', { name: 'New card in To do' });
      await field.fill(title);
      await field.press('Enter');
      await page.getByRole('button', { name: `Move ${title}` }).waitFor();
    }
    soft(
      'board',
      await hear('Board', 'focus "Move Ship it" (entering the To do list)', async () => {
        await page.getByRole('button', { name: 'Edit Write tests' }).waitFor();
        await page.locator('body').focus();
        await page.getByRole('button', { name: 'Move Ship it' }).focus();
      }),
      /To do cards/i,
      /list/i,
      /3 items/i,
      /Move Ship it/,
    );
    soft(
      'board',
      await hear('Board', 'Space (pick up)', () => page.keyboard.press('Space'), 1_500),
      /Picked up|pick/i,
    );
    await hear('Board', 'Right arrow', () => page.keyboard.press('ArrowRight'), 1_200);
    await hear('Board', 'Right arrow', () => page.keyboard.press('ArrowRight'), 1_200);
    soft(
      'board',
      await hear('Board', 'Space (drop)', () => page.keyboard.press('Space'), 1_500),
      /Dropped Ship it in column Done, position 1 of 1/,
    );
    soft(
      'workspace',
      await hear('Workspace', 'focus the board link in the sidebar', () =>
        page
          .getByRole('navigation', { name: 'Boards' })
          .getByRole('link', { name: 'Launch plan' })
          .focus(),
      ),
      /Boards, navigation landmark/i,
      /Launch plan/,
    );
  });

  await test.step('7. History', async () => {
    await page
      .getByRole('navigation', { name: 'Notes' })
      .getByRole('link', { name: 'Trip plan' })
      .click();
    await page.getByRole('textbox', { name: 'Title' }).waitFor();
    soft(
      'history',
      await hear(
        'History',
        'open History',
        () => page.getByRole('button', { name: 'History' }).click(),
        1_200,
      ),
      /Version history/,
      /dialog/i,
    );
    const history = page.getByRole('dialog', { name: 'Version history' });
    await history.getByRole('textbox', { name: 'Name this version' }).fill('First draft');
    await history.getByRole('button', { name: 'Save version' }).click();
    soft(
      'history',
      await hear('History', 'focus the saved version', () =>
        history.getByRole('button', { name: /First draft/ }).focus(),
      ),
      /Versions/,
      /list/i,
      /First draft/,
    );
    await history.getByRole('button', { name: /First draft/ }).click();
    await history.getByRole('region', { name: 'Preview' }).waitFor();
    soft(
      'history',
      await hear('History', 'focus "Restore this version" (in the preview)', () =>
        history.getByRole('button', { name: 'Restore this version' }).focus(),
      ),
      /Preview/i,
      /Restore this version/,
    );
    await hear('History', 'Enter on "Restore this version"', () => page.keyboard.press('Enter'));
    soft(
      'history',
      await hear(
        'History',
        'confirm Restore',
        () => history.getByRole('button', { name: 'Restore', exact: true }).click(),
        2_000,
      ),
      /Version restored/,
    );
  });

  await test.step('8. Search', async () => {
    soft(
      'search',
      await hear(
        'Search',
        'Ctrl+K',
        async () => {
          await page.getByRole('button', { name: /^Search notes/ }).focus();
          await page.keyboard.press('Control+k');
        },
        1_200,
      ),
      /Search notes by meaning/i,
      /combo ?box/i,
    );
    const box = page.getByRole('combobox', { name: 'Search notes by meaning' });
    await expect(
      page.getByRole('dialog', { name: 'Search notes' }).getByRole('status'),
    ).toContainText('Searches run on this device', { timeout: 240_000 });
    soft(
      'search',
      await hear(
        'Search',
        'type a question',
        async () => {
          await box.pressSequentially('where do we stay', { delay: 60 });
          await expect(page.getByRole('option').first()).toBeVisible({ timeout: 60_000 });
        },
        2_000,
      ),
      /results?/i,
    );
    soft(
      'search',
      await hear('Search', 'Down arrow', () => box.press('ArrowDown')),
      /Trip plan|Where we stay|Flights/,
    );
    await box.press('Escape');
  });

  let viewLink = '';
  await test.step('9. Share dialog (signed in)', async () => {
    await page.goto('/sign-in');
    await page.getByLabel('Email').fill(EMAIL);
    await page.getByLabel('Password').fill(PASSWORD);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByRole('button', { name: /^Account: / })).toBeVisible();
    await page.goto('/');
    await page.getByRole('link', { name: 'Open my notes' }).click();
    await page.getByRole('button', { name: 'Publish to sync' }).click();
    await expect(page.getByText('Synced to your account')).toBeVisible({ timeout: 30_000 });
    await toPage(page);
    soft(
      'share',
      await hear(
        'Share dialog',
        'open Share',
        () => page.getByRole('button', { name: 'Share', exact: true }).click(),
        1_200,
      ),
      /Share this workspace/,
      /dialog/i,
    );
    const share = page.getByRole('dialog', { name: 'Share this workspace' });
    soft(
      'share',
      await hear('Share dialog', 'from the Edit option to the View option', async () => {
        await share.getByRole('radio', { name: 'Edit' }).focus();
        await share.getByRole('radio', { name: 'View' }).focus();
      }),
      /View/,
      /radio button/i,
    );
    await share.getByRole('radio', { name: 'View' }).check();
    await share.getByRole('button', { name: 'Create link' }).click();
    const field = share.getByRole('textbox', { name: 'New link (Can view, no expiry)' });
    viewLink = await field.inputValue();
    soft(
      'share',
      await hear('Share dialog', 'focus the new link', () => field.focus()),
      /New link \(Can view, no expiry\)/i,
    );
    soft(
      'share',
      await hear('Share dialog', 'focus its revoke button', () =>
        share.getByRole('button', { name: /^Revoke link: Can view/ }).focus(),
      ),
      /Revoke link: Can view, no expiry/i,
      /button/i,
    );
    await share.getByRole('button', { name: 'Done' }).click();
  });

  await test.step('10. Read-only note (a view link)', async () => {
    const guest = await (
      await browser.newContext({ viewport: { width: 1280, height: 800 } })
    ).newPage();
    await guest.goto(viewLink);
    await expect(guest.getByRole('region', { name: 'Sync' })).toContainText('Can view', {
      timeout: 60_000,
    });
    await guest
      .getByRole('navigation', { name: 'Notes' })
      .getByRole('link', { name: 'Trip plan' })
      .click();
    await guest.getByText('View only').waitFor({ timeout: 30_000 });
    await toPage(guest);
    soft(
      'read-only',
      await browse('Read-only note', 'next level-1 heading (H key)', keys.moveToNextHeadingLevel1),
      /Trip plan/,
    );
    soft(
      'read-only',
      await browse('Read-only note', 'the next 4 items after the heading', keys.moveToNext, 4),
      /View only: you can read this note but not change it/i,
      /Title, edit, read only/i,
      /Note content/,
    );
    await guest.context().close();
  });

  await test.step('11. Sign-in errors', async () => {
    const visitor = await (
      await browser.newContext({ viewport: { width: 1280, height: 800 } })
    ).newPage();
    await visitor.goto('/sign-in');
    await visitor.getByLabel('Email').fill('nobody@bench.knitpad.invalid');
    await visitor.getByLabel('Password').fill('not the password');
    await toPage(visitor);
    soft(
      'sign-in',
      await hear(
        'Sign-in errors',
        'submit a wrong password',
        () => visitor.getByRole('button', { name: 'Sign in' }).click(),
        2_500,
      ),
      /alert/i,
      /email and password don.t match/i,
    );
    await visitor.context().close();
  });
});
