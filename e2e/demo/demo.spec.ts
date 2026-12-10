import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { PRODUCTION_SYNC_URL, PRODUCTION_WEB_URL } from '../production/urls.ts';

// The demo video (docs/DEMO-SCRIPT.md), recorded from the live site by a script rather than by
// hand (D65): two browsers side by side, the owner on the left and a guest with an edit link on
// the right, with captions. Every frame is the real app talking to the real sync server.
//
// Needs an account (KNITPAD_DEMO_EMAIL, KNITPAD_DEMO_PASSWORD), e.g. from bench-account.ts with
// --name; the run deletes it at the end, also when it fails. Needs ffmpeg (FFMPEG, or on the PATH). Writes
// e2e/demo/out/knitpad-demo.mp4.

const EMAIL = process.env['KNITPAD_DEMO_EMAIL'] ?? '';
const PASSWORD = process.env['KNITPAD_DEMO_PASSWORD'] ?? '';
const FFMPEG = process.env['FFMPEG'] ?? 'ffmpeg';
const OUT = resolve(import.meta.dirname, 'out');
const SIZE = { width: 960, height: 1080 };

const editor = (page: Page) => page.getByRole('textbox', { name: 'Note content' });
const pill = (page: Page) => page.getByRole('status').filter({ hasText: /synced|Online|Offline/ });

/** The note's text without the other device's caret label (see production.spec.ts). */
const noteText = (page: Page) =>
  page.evaluate(() => {
    const content = document.querySelector('[aria-label="Note content"]')?.cloneNode(true);
    if (!(content instanceof HTMLElement)) return null;
    for (const caret of content.querySelectorAll('.kp-caret')) caret.remove();
    return content.textContent;
  });

async function device(browser: Browser, name: string) {
  const context = await browser.newContext({
    viewport: SIZE,
    colorScheme: 'light',
    recordVideo: { dir: resolve(OUT, name), size: SIZE },
  });
  const page = await context.newPage();
  return { page, startedAt: Date.now() };
}

/** Closes the "ready to work offline" notice and waits until the service worker controls the page. */
async function installed(page: Page): Promise<void> {
  const ok = page.getByRole('button', { name: 'OK', exact: true });
  await ok
    .waitFor({ timeout: 20_000 })
    .then(() => ok.click())
    .catch(() => undefined);
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await expect
    .poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null))
    .toBe(true);
}

/**
 * Opens the search palette and waits until the model is loaded. With the button rather than
 * Ctrl+K, and again if needed: a route change's view transition swallows input for a moment (D51).
 */
async function searchReady(page: Page): Promise<void> {
  const palette = page.getByRole('dialog', { name: 'Search notes' });
  await expect(async () => {
    await page.getByRole('button', { name: /^Search notes/ }).click({ timeout: 2_000 });
    await expect(palette.getByRole('combobox', { name: 'Search notes by meaning' })).toBeFocused({
      timeout: 2_000,
    });
  }).toPass({ timeout: 30_000 });
  await expect(palette.getByRole('status')).toContainText('Searches run on this device', {
    timeout: 240_000,
  });
}

function srtTime(seconds: number): string {
  const ms = Math.max(0, Math.round(seconds * 1000));
  const pad = (n: number, width = 2) => String(n).padStart(width, '0');
  return `${pad(Math.floor(ms / 3_600_000))}:${pad(Math.floor(ms / 60_000) % 60)}:${pad(
    Math.floor(ms / 1000) % 60,
  )},${pad(ms % 1000, 3)}`;
}

// Whatever happens in the recording, the demo account goes (D63), with everything it owns.
test.afterEach(async ({ playwright }) => {
  if (EMAIL === '' || PASSWORD === '') return;
  const api = await playwright.request.newContext({
    baseURL: PRODUCTION_SYNC_URL,
    extraHTTPHeaders: { origin: PRODUCTION_WEB_URL },
  });
  const signIn = await api.post('/auth/sign-in', { data: { email: EMAIL, password: PASSWORD } });
  // 401: the account is already gone.
  if (signIn.status() !== 401) {
    expect(signIn.status()).toBe(200);
    const deleted = await api.post('/auth/delete-account', { data: { confirmEmail: EMAIL } });
    expect(deleted.status()).toBe(204);
  }
  await api.dispose();
});

test('record the demo video', async ({ browser }) => {
  test.skip(EMAIL === '' || PASSWORD === '', 'needs KNITPAD_DEMO_EMAIL and KNITPAD_DEMO_PASSWORD');
  test.setTimeout(25 * 60_000);
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });

  // Before the video starts (trimmed off): wake the server, sign the owner in, let both browsers
  // install the app so it works offline.
  await fetch(`${PRODUCTION_SYNC_URL}/health`);
  const left = await device(browser, 'owner');
  const right = await device(browser, 'guest');
  const a = left.page;
  const b = right.page;
  await a.goto('/sign-in');
  await a.getByLabel('Email').fill(EMAIL);
  await a.getByLabel('Password').fill(PASSWORD);
  await a.getByRole('button', { name: 'Sign in' }).click();
  await expect(a.getByRole('button', { name: /^Account: / })).toBeVisible();
  await a.goto('/');
  await installed(a);
  await b.goto('/');
  await installed(b);

  // Load the search model once (about 20 MB, then cached), so the search scene doesn't wait for
  // the download. From then on the app starts search by itself on each visit.
  await a.getByRole('link', { name: 'Open my notes' }).click();
  await expect(a.getByRole('heading', { level: 1, name: 'Your notes' })).toBeVisible();
  await searchReady(a);
  await a.keyboard.press('Escape');
  await a.goto('/');

  const start = Date.now();
  const captions: { at: number; text: string }[] = [];
  const say = (text: string) => captions.push({ at: (Date.now() - start) / 1000, text });
  const pause = (ms: number) => a.waitForTimeout(ms);

  say('knitpad: notes and boards that live in your browser first. Left: Jagrat. Right: a guest.');
  await pause(4_500);
  await a.getByRole('link', { name: 'Open my notes' }).click();
  await expect(a.getByRole('heading', { level: 1, name: 'Your notes' })).toBeVisible();
  await pause(1_000);

  say('Offline, every keystroke is saved on the device.');
  await a.context().setOffline(true);
  await expect(pill(a)).toHaveText(/Offline/);
  await pause(1_200);
  await a.getByRole('button', { name: 'New note' }).click();
  await expect(a.getByRole('textbox', { name: 'Title' })).toBeFocused();
  await a.keyboard.type('Trip plan', { delay: 70 });
  await a.keyboard.press('Enter');
  for (const [i, line] of [
    'Flights land Friday at 9:40. Tram 28 from Martim Moniz.',
    'Saturday: Belém in the morning, LX Factory after lunch.',
    'Where we stay: a flat in Alfama, near the castle.',
  ].entries()) {
    if (i > 0) await a.keyboard.press('Enter');
    await a.keyboard.type(line, { delay: 28 });
  }
  await pause(1_000);
  say('Even a reload works with no network: the app itself is cached.');
  await pause(1_500);
  await a.reload();
  await expect(editor(a)).toContainText('Where we stay');
  await pause(2_500);

  say('Back online, publish the workspace so it syncs, and save a named version.');
  await a.context().setOffline(false);
  await a.getByRole('button', { name: 'Publish to sync' }).click();
  await expect(a.getByText('Synced to your account')).toBeVisible();
  await expect(pill(a)).toHaveText(/All changes synced/, { timeout: 30_000 });
  await pause(1_200);
  await a.getByRole('button', { name: 'History' }).click();
  const history = a.getByRole('dialog', { name: 'Version history' });
  await history
    .getByRole('textbox', { name: 'Name this version' })
    .pressSequentially('First draft', {
      delay: 60,
    });
  await history.getByRole('button', { name: 'Save version' }).click();
  await expect(
    history.getByRole('list', { name: 'Versions' }).getByText('First draft'),
  ).toBeVisible();
  await pause(1_500);
  await history.getByRole('button', { name: 'Close' }).click();
  await pause(800);

  say('Share an edit link. Whoever opens it joins, no account needed.');
  await a.getByRole('button', { name: 'Share', exact: true }).click();
  const share = a.getByRole('dialog', { name: 'Share this workspace' });
  await share.getByRole('radio', { name: 'Edit' }).check();
  await pause(600);
  await share.getByRole('button', { name: 'Create link' }).click();
  const link = await share
    .getByRole('textbox', { name: 'New link (Can edit, no expiry)' })
    .inputValue();
  await pause(1_800);
  await share.getByRole('button', { name: 'Done' }).click();
  await b.goto(link);
  await expect(b.getByRole('region', { name: 'Sync' })).toContainText('Can edit');
  await pause(800);
  await b
    .getByRole('navigation', { name: 'Notes' })
    .getByRole('link', { name: 'Trip plan' })
    .click();
  await expect(editor(b)).toContainText('Where we stay', { timeout: 30_000 });
  await pause(1_500);

  say(
    'Live: each device keeps a full copy and the server relays changes. Cursors show who is where.',
  );
  await editor(a).click();
  await a.keyboard.press('Control+End');
  await a.keyboard.press('Enter');
  await a.keyboard.type('Sunday: Sintra if the weather holds.', { delay: 45 });
  await editor(b).getByText('LX Factory after lunch.').click();
  await b.keyboard.press('End');
  await b.keyboard.type(' Dinner at eight.', { delay: 70 });
  await expect(editor(a)).toContainText('Dinner at eight.');
  await pause(2_000);

  say('Now both go offline and change the same paragraph.');
  await a.context().setOffline(true);
  await b.context().setOffline(true);
  await expect(pill(a)).toHaveText(/Offline/);
  await pause(1_000);
  await editor(a).getByText('Flights land Friday').click();
  await a.keyboard.press('End');
  await a.keyboard.type(' Car pick-up at 11.', { delay: 55 });
  await editor(b).getByText('Flights land Friday').click();
  await b.keyboard.press('Home');
  await b.keyboard.type('Booked! ', { delay: 80 });
  await pause(2_500);

  say('Reconnect: no conflict dialog. Both copies merge to the same text.');
  await a.context().setOffline(false);
  await b.context().setOffline(false);
  await expect
    .poll(
      async () => {
        const [x, y] = [await noteText(a), await noteText(b)];
        return x === y && x?.includes('Car pick-up') && x.includes('Booked!');
      },
      { timeout: 60_000 },
    )
    .toBe(true);
  await pause(3_500);

  say('Version history: restore the first draft. A restore is a new edit, so undo takes it back.');
  await a.getByRole('button', { name: 'History' }).click();
  await history.getByRole('button', { name: /First draft/ }).click();
  await expect(history.getByRole('region', { name: 'Preview' })).toContainText('Where we stay');
  await pause(1_800);
  await history.getByRole('button', { name: 'Restore this version' }).click();
  await pause(700);
  await history.getByRole('button', { name: 'Restore', exact: true }).click();
  await expect(a.getByText('Version restored. Undo takes it back.')).toBeVisible();
  await expect(editor(b)).not.toContainText('Booked!');
  await pause(2_500);
  await a
    .getByRole('toolbar', { name: 'Formatting' })
    .getByRole('button', { name: 'Undo' })
    .click();
  await expect(editor(b)).toContainText('Booked!');
  await pause(2_500);

  say('Revoke the link: the guest stops syncing at once and keeps a read-only copy.');
  await a.getByRole('button', { name: 'Share', exact: true }).click();
  await pause(700);
  await share.getByRole('button', { name: /^Revoke link: Can edit/ }).click();
  await expect(b.getByRole('region', { name: 'Sync' })).toContainText('Access ended');
  await pause(1_200);
  await share.getByRole('button', { name: 'Done' }).click();
  await pause(2_000);

  say('Search by meaning runs entirely on the device.');
  const search = a.getByRole('dialog', { name: 'Search notes' });
  const box = search.getByRole('combobox', { name: 'Search notes by meaning' });
  await searchReady(a);
  await box.pressSequentially('where are we sleeping', { delay: 70 });
  await expect(search.getByRole('option').first()).toContainText('Trip plan', { timeout: 60_000 });
  await pause(2_000);
  await box.press('Escape');
  say('It works offline too, and no note text ever leaves the browser.');
  await a.context().setOffline(true);
  await expect(pill(a)).toHaveText(/Offline/);
  await pause(1_000);
  await searchReady(a);
  await box.pressSequentially('when does the plane arrive', { delay: 70 });
  await expect(search.getByRole('option').first()).toContainText('Trip plan', { timeout: 30_000 });
  await pause(1_500);
  await box.press('Enter');
  await pause(3_000);

  say(
    'Proven by property tests and three-browser offline merges; 0 axe violations. Write-up: jagratarora.com/blog/knitpad-local-first',
  );
  await pause(6_000);
  const end = Date.now();

  // Closing both browsers saves the videos; afterEach deletes the account.
  const [ownerRecording, guestRecording] = [a.video(), b.video()];
  if (ownerRecording === null || guestRecording === null) throw new Error('no video recorded');
  await a.context().close();
  await b.context().close();
  const ownerVideo = await ownerRecording.path();
  const guestVideo = await guestRecording.path();

  const duration = (end - start) / 1000;
  writeFileSync(
    resolve(OUT, 'captions.srt'),
    captions
      .map(({ at, text }, i) => {
        const until = captions[i + 1]?.at ?? duration;
        return `${String(i + 1)}\n${srtTime(at)} --> ${srtTime(until)}\n${text}\n`;
      })
      .join('\n'),
  );
  copyFileSync(ownerVideo, resolve(OUT, 'owner.webm'));
  copyFileSync(guestVideo, resolve(OUT, 'guest.webm'));
  const style =
    'FontName=Segoe UI,FontSize=10,PrimaryColour=&H00FFFFFF,OutlineColour=&H70000000,BorderStyle=3,Outline=6,Shadow=0,MarginV=24';
  execFileSync(
    FFMPEG,
    [
      '-y',
      '-ss',
      String((start - left.startedAt) / 1000),
      '-i',
      'owner.webm',
      '-ss',
      String((start - right.startedAt) / 1000),
      '-i',
      'guest.webm',
      '-filter_complex',
      `[0:v]setpts=PTS-STARTPTS,setsar=1[l];[1:v]setpts=PTS-STARTPTS,setsar=1[r];[l][r]hstack=inputs=2,drawbox=x=958:y=0:w=4:h=1080:color=0x292524@0.35:t=fill,subtitles=captions.srt:force_style='${style}'[v]`,
      '-map',
      '[v]',
      '-t',
      String(duration),
      '-r',
      '30',
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      '-crf',
      '24',
      '-preset',
      'slow',
      '-movflags',
      '+faststart',
      'knitpad-demo.mp4',
    ],
    { cwd: OUT, stdio: 'inherit' },
  );
});
