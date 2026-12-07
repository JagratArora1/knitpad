import { expect, test, type Page } from '@playwright/test';
import { newDevice, signedUpDevice } from './account-helpers.ts';
import { watchRefusedUpdates } from './sync-frames.ts';
import { currentNote, forceText, readNote } from './test-hook.ts';

// M4 acceptance (D50, D51), with accounts and the real sync rules. An owner shares a workspace by
// a view link and an edit link. The view-link guest can't change the note, in the UI or on the
// server; the edit-link guest edits live; revoking the view link cuts its guest off at once and
// the link stops working. Two people who move one board card at once, offline, end up with it in
// one column.

const editor = (page: Page) => page.getByRole('textbox', { name: 'Note content' });
const pill = (page: Page) => page.getByRole('status').filter({ hasText: /synced|Online|Offline/ });
const syncBox = (page: Page) => page.getByRole('region', { name: 'Sync' });
const shareDialog = (page: Page) => page.getByRole('dialog', { name: 'Share this workspace' });
const cards = (page: Page, column: string) =>
  page.getByRole('list', { name: `${column} cards` }).getByRole('listitem');

/** Publishes the open workspace to the signed-in account and waits until it has uploaded. */
async function publish(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Publish to sync' }).click();
  await expect(page.getByText('Synced to your account')).toBeVisible();
  await expect(pill(page)).toHaveText(/All changes synced/);
}

/** Creates a share link with no expiry in the share dialog (opening it if needed); returns its URL. */
async function createShareLink(page: Page, permission: 'View' | 'Edit'): Promise<string> {
  const dialog = shareDialog(page);
  if (!(await dialog.isVisible()))
    await page.getByRole('button', { name: 'Share', exact: true }).click();
  await dialog.getByRole('radio', { name: permission }).check();
  await dialog.getByRole('button', { name: 'Create link' }).click();
  const can = permission === 'View' ? 'Can view' : 'Can edit';
  const field = dialog.getByRole('textbox', { name: `New link (${can}, no expiry)` });
  await expect(field).toHaveValue(/\/s\/[A-Za-z0-9_-]{43}$/);
  return field.inputValue();
}

/** Types at the end of the note's last line. */
async function typeAtEnd(page: Page, text: string): Promise<void> {
  await editor(page).click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type(text);
}

/** From the start page into this device's default workspace. */
async function openMyNotes(page: Page): Promise<void> {
  await page.goto('/');
  await page.getByRole('link', { name: 'Open my notes' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Your notes' })).toBeVisible();
}

/** Opens a shared workspace's note through the sidebar. */
async function openNote(page: Page, title: string): Promise<void> {
  await page.getByRole('navigation', { name: 'Notes' }).getByRole('link', { name: title }).click();
  await expect(editor(page)).toBeVisible();
}

test('view and edit links: read-only in the UI and on the server, live edits, and revoking', async ({
  browser,
  request,
}) => {
  // Four browser contexts and an argon2 hash: 2 minutes with four workers on a busy Windows PC.
  test.setTimeout(240_000);

  // The owner writes a note, publishes the workspace and creates a view link and an edit link.
  const owner = await signedUpDevice(browser, request, 'Olive Owner');
  await openMyNotes(owner);
  await owner.getByRole('button', { name: 'New note' }).click();
  await expect(owner.getByRole('textbox', { name: 'Title' })).toBeFocused();
  await owner.keyboard.type('Team plan');
  await owner.keyboard.press('Enter');
  await owner.keyboard.type('Owner wrote this.');
  await publish(owner);
  const viewLink = await createShareLink(owner, 'View');
  const editLink = await createShareLink(owner, 'Edit');
  await expect(
    shareDialog(owner).getByRole('button', { name: /^Revoke link: Can (view|edit), no expiry$/ }),
  ).toHaveCount(2);
  await shareDialog(owner).getByRole('button', { name: 'Done' }).click();
  await expect(owner.getByRole('button', { name: 'Share', exact: true })).toBeFocused();

  // A guest without an account opens the view link: everything reads, nothing edits.
  const viewer = await newDevice(browser);
  const refusedUpdates = watchRefusedUpdates(viewer);
  await viewer.goto(viewLink);
  await expect(syncBox(viewer)).toContainText('Shared with you');
  await expect(syncBox(viewer)).toContainText('Can view');
  // The link replaced itself in the address bar.
  expect(new URL(viewer.url()).pathname).toMatch(/^\/w\/[^/]+$/);
  await expect(viewer.getByRole('button', { name: 'New note' })).toBeDisabled();
  await openNote(viewer, 'Team plan');
  await expect(editor(viewer)).toContainText('Owner wrote this.');
  await expect(
    viewer.getByText('View only: you can read this note but not change it.'),
  ).toBeVisible();
  await expect(editor(viewer)).toHaveAttribute('aria-readonly', 'true');
  await expect(viewer.getByRole('textbox', { name: 'Title' })).not.toBeEditable();
  await expect(viewer.getByRole('toolbar', { name: 'Formatting' })).toHaveCount(0);
  await editor(viewer).click();
  await viewer.keyboard.type('Typed by the viewer.');
  expect((await readNote(viewer)).json.content).not.toContain('Typed by the viewer.');

  // The server: a client that ignores the read-only UI writes into its own copy anyway. The
  // server answers "not applied" (Hocuspocus SyncStatus 0) and passes it to nobody.
  const note = await currentNote(viewer);
  const refusedBefore = refusedUpdates(note);
  await forceText(viewer, 'Forced in by the viewer.');
  await expect(editor(viewer)).toContainText('Forced in by the viewer.');
  await expect.poll(() => refusedUpdates(note)).toBeGreaterThan(refusedBefore);
  expect((await readNote(owner)).json.content).not.toContain('Forced in by the viewer.');

  // A guest without an account opens the edit link and edits live with the owner.
  const guest = await newDevice(browser);
  await guest.goto(editLink);
  await expect(syncBox(guest)).toContainText('Shared with you');
  await expect(syncBox(guest)).toContainText('Can edit');
  await openNote(guest, 'Team plan');
  await expect(editor(guest)).toContainText('Owner wrote this.');
  await expect(editor(guest)).toHaveAttribute('aria-readonly', 'false');
  // What the server sent this new device has nothing of the viewer's.
  await expect(pill(guest)).toHaveText(/All changes synced/);
  expect((await readNote(guest)).json.content).not.toContain('Forced in by the viewer.');

  await typeAtEnd(guest, ' The guest added this.');
  await expect(editor(owner)).toContainText('The guest added this.');
  // The viewer still reads every change live.
  await expect(editor(viewer)).toContainText('The guest added this.');
  await typeAtEnd(owner, ' The owner replied.');
  await expect(editor(guest)).toContainText('The owner replied.');

  // The owner revokes the view link: its guest is cut off at once and keeps what it had,
  // read-only; the edit link and its guest are untouched.
  await owner.getByRole('button', { name: 'Share', exact: true }).click();
  await shareDialog(owner)
    .getByRole('button', { name: 'Revoke link: Can view, no expiry' })
    .click();
  await expect(shareDialog(owner).getByRole('status')).toHaveText(
    'Revoked: Can view, no expiry. Anyone using it loses access now.',
  );
  await expect(
    shareDialog(owner).getByRole('button', { name: 'Revoke link: Can edit, no expiry' }),
  ).toBeVisible();
  await shareDialog(owner).getByRole('button', { name: 'Done' }).click();

  await expect(syncBox(viewer)).toContainText('Access ended');
  await expect(editor(viewer)).toHaveAttribute('aria-readonly', 'true');
  await typeAtEnd(owner, ' Still live after the revoke.');
  await expect(editor(guest)).toContainText('Still live after the revoke.');

  // After a reload the viewer's device still has its copy, still read-only, and doesn't sync.
  await viewer.reload();
  await expect(syncBox(viewer)).toContainText('Access ended');
  await expect(editor(viewer)).toContainText('Owner wrote this.');
  await expect(editor(viewer)).toHaveAttribute('aria-readonly', 'true');

  // The revoked link no longer opens anything, on any device.
  const late = await newDevice(browser);
  await late.goto(viewLink);
  await expect(
    late.getByRole('heading', { level: 1, name: 'This link didn’t work' }),
  ).toBeVisible();
  await expect(late.getByRole('alert')).toHaveText(/expired or was revoked/);

  for (const page of [owner, viewer, guest, late]) await page.context().close();
});

const COLUMNS = ['To do', 'Doing', 'Done'] as const;

/** The columns showing a card titled `title`, once per copy of it. */
async function columnsHolding(page: Page, title: string): Promise<string[]> {
  const found: string[] = [];
  for (const column of COLUMNS) {
    const count = await cards(page, column).filter({ hasText: title }).count();
    for (let i = 0; i < count; i += 1) found.push(column);
  }
  return found;
}

/** The keyboard path (D49): pick the card up, move it `steps` columns right, drop it. */
async function moveRight(page: Page, title: string, steps: number, to: string): Promise<void> {
  await page.getByRole('button', { name: `Move ${title}` }).focus();
  await page.keyboard.press('Space');
  for (let step = 0; step < steps; step += 1) await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Space');
  await expect(page.getByText(`Dropped ${title} in column ${to}, position 1 of 1.`)).toBeAttached();
}

test('a card two people move at once, offline, ends in one column for both', async ({
  browser,
  request,
}) => {
  // Two contexts, an argon2 hash and two offline round trips: 80 s on a busy Windows PC.
  test.setTimeout(180_000);
  const CARD = 'Fix the login bug';

  // The owner makes a board with one card, publishes it and shares an edit link.
  const owner = await signedUpDevice(browser, request, 'Bo Board');
  await openMyNotes(owner);
  await owner.getByRole('button', { name: 'New board' }).click();
  await owner.getByRole('textbox', { name: 'Board title' }).fill('Sprint');
  await owner.getByRole('button', { name: 'Add To do, Doing and Done' }).click();
  await owner.getByRole('textbox', { name: 'New card in To do' }).fill(CARD);
  await owner.getByRole('textbox', { name: 'New card in To do' }).press('Enter');
  await expect(cards(owner, 'To do')).toHaveText([new RegExp(CARD)]);
  await publish(owner);
  const editLink = await createShareLink(owner, 'Edit');
  await shareDialog(owner).getByRole('button', { name: 'Done' }).click();

  const guest = await newDevice(browser);
  await guest.goto(editLink);
  await guest
    .getByRole('navigation', { name: 'Boards' })
    .getByRole('link', { name: 'Sprint' })
    .click();
  await expect(cards(guest, 'To do')).toHaveText([new RegExp(CARD)]);
  for (const page of [owner, guest]) await expect(pill(page)).toHaveText(/All changes synced/);

  // Both go offline and move the same card to different columns.
  for (const page of [owner, guest]) await page.context().setOffline(true);
  for (const page of [owner, guest]) await expect(pill(page)).toHaveText(/Offline/);
  await moveRight(owner, CARD, 1, 'Doing');
  await moveRight(guest, CARD, 2, 'Done');
  expect(await columnsHolding(owner, CARD)).toEqual(['Doing']);
  expect(await columnsHolding(guest, CARD)).toEqual(['Done']);

  // Back online, both show the card once, in the same column: one of the two moves wins.
  for (const page of [guest, owner]) await page.context().setOffline(false);
  for (const page of [owner, guest]) await expect(pill(page)).toHaveText(/All changes synced/);
  await expect
    .poll(
      async () => {
        const [mine, theirs] = await Promise.all([
          columnsHolding(owner, CARD),
          columnsHolding(guest, CARD),
        ]);
        return mine.length === 1 && mine.join() === theirs.join()
          ? 'one column, the same on both'
          : JSON.stringify({ owner: mine, guest: theirs });
      },
      { timeout: 20_000 },
    )
    .toBe('one column, the same on both');
  const [winner] = await columnsHolding(owner, CARD);
  expect(['Doing', 'Done']).toContain(winner);
  await expect(cards(owner, 'To do')).toHaveCount(0);
  await expect(cards(guest, 'To do')).toHaveCount(0);

  for (const page of [owner, guest]) await page.context().close();
});
