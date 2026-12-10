import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { PRODUCTION_SYNC_URL, PRODUCTION_WEB_URL } from '../production/urls.ts';
import CAPTIONS from './captions.json' with { type: 'json' };

// The demo video (docs/DEMO-SCRIPT.md), recorded from the live site by a script rather than by
// hand (D65): two browsers side by side, the owner on the left and a guest with an edit link on
// the right, with captions. Every frame is the real app talking to the real sync server.
//
// Needs an account (KNITPAD_DEMO_EMAIL, KNITPAD_DEMO_PASSWORD), e.g. from bench-account.ts with
// --name; the run deletes it at the end, also when it fails. Needs ffmpeg (FFMPEG, or on the PATH). Writes
// e2e/demo/out/knitpad-demo.mp4.

const EMAIL = process.env['KNITPAD_DEMO_EMAIL'] ?? '';
/**
 * Optional narration (D65): a JSON array of { text, seconds }, one per caption, from a local
 * text-to-speech run. Each scene then lasts until its line has been spoken; the voice itself is
 * mixed in after recording, starting VOICE_LEAD seconds after each caption.
 */
const NARRATION = process.env['KNITPAD_DEMO_NARRATION'];
const VOICE_LEAD = 0.35;
const VOICE_TAIL = 0.45;
const spoken = new Map<string, number>();
if (NARRATION !== undefined) {
  const lines: unknown = JSON.parse(readFileSync(NARRATION, 'utf8'));
  if (!Array.isArray(lines)) throw new Error('narration: expected an array');
  for (const line of lines as unknown[]) {
    if (typeof line !== 'object' || line === null) throw new Error('narration: bad line');
    const { text, seconds } = line as { text?: unknown; seconds?: unknown };
    if (typeof text !== 'string' || typeof seconds !== 'number') {
      throw new Error('narration: each line needs text and seconds');
    }
    spoken.set(text, seconds);
  }
  const missing = Object.values(CAPTIONS).filter((text) => !spoken.has(text));
  if (missing.length > 0) throw new Error(`narration: no recording of ${missing.join(' | ')}`);
}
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
  const elapsed = () => (Date.now() - start) / 1000;
  const captions: { at: number; text: string }[] = [];
  let voiceFree = 0;
  /** Shows a caption once the previous one has been read aloud (when narrated). */
  const say = async (key: keyof typeof CAPTIONS) => {
    const wait = voiceFree - elapsed();
    if (wait > 0) await a.waitForTimeout(wait * 1000);
    const text = CAPTIONS[key];
    captions.push({ at: elapsed(), text });
    voiceFree = elapsed() + VOICE_LEAD + (spoken.get(text) ?? 0) + VOICE_TAIL;
  };
  const pause = (ms: number) => a.waitForTimeout(ms);

  await say('intro');
  await pause(4_500);
  await a.getByRole('link', { name: 'Open my notes' }).click();
  await expect(a.getByRole('heading', { level: 1, name: 'Your notes' })).toBeVisible();
  await pause(1_000);

  await say('offline');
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
  await say('reload');
  await pause(1_500);
  await a.reload();
  await expect(editor(a)).toContainText('Where we stay');
  await pause(2_500);

  await say('publish');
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

  await say('share');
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
  await expect(share).toBeHidden();
  await b.goto(link);
  await expect(b.getByRole('region', { name: 'Sync' })).toContainText('Can edit');
  await pause(800);
  await b
    .getByRole('navigation', { name: 'Notes' })
    .getByRole('link', { name: 'Trip plan' })
    .click();
  await expect(editor(b)).toContainText('Where we stay', { timeout: 30_000 });
  await pause(1_500);

  await say('live');
  // A new paragraph after the last one. Under load the editor can miss where a click put the
  // caret (it once split a paragraph, once added at the top), so check and, if wrong, undo and
  // try again.
  await expect(async () => {
    await editor(a).getByText('near the castle.').click();
    await a.waitForTimeout(300);
    await a.keyboard.press('Control+End');
    await a.waitForTimeout(300);
    await a.keyboard.press('Enter');
    await a.waitForTimeout(200);
    const atEnd = await a.evaluate(() => {
      const content = document.querySelector('[aria-label="Note content"]')?.cloneNode(true);
      if (!(content instanceof HTMLElement)) return false;
      for (const caret of content.querySelectorAll('.kp-caret')) caret.remove();
      const blocks = [...content.querySelectorAll('p')].map((p) => p.textContent);
      return blocks.at(-1) === '' && blocks.at(-2)?.endsWith('near the castle.') === true;
    });
    if (!atEnd) {
      await a.keyboard.press('Control+z');
      throw new Error('the new paragraph is not at the end');
    }
  }).toPass({ timeout: 30_000 });
  await a.keyboard.type('Sunday: Sintra if the weather holds.', { delay: 45 });
  await expect
    .poll(() => noteText(a))
    .toContain('near the castle.Sunday: Sintra if the weather holds.');
  await editor(b).getByText('LX Factory after lunch.').click();
  await b.keyboard.press('End');
  await b.keyboard.type(' Dinner at eight.', { delay: 70 });
  await expect(editor(a)).toContainText('Dinner at eight.');
  await pause(2_000);

  await say('partition');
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

  await say('converge');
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

  await say('restore');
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

  await say('revoke');
  await a.getByRole('button', { name: 'Share', exact: true }).click();
  await pause(700);
  await share.getByRole('button', { name: /^Revoke link: Can edit/ }).click();
  await expect(b.getByRole('region', { name: 'Sync' })).toContainText('Access ended');
  await pause(1_200);
  await share.getByRole('button', { name: 'Done' }).click();
  await pause(2_000);

  await say('search');
  const search = a.getByRole('dialog', { name: 'Search notes' });
  const box = search.getByRole('combobox', { name: 'Search notes by meaning' });
  await searchReady(a);
  await box.pressSequentially('where are we sleeping', { delay: 70 });
  await expect(search.getByRole('option').first()).toContainText('Trip plan', { timeout: 60_000 });
  await pause(2_000);
  await box.press('Escape');
  await say('searchOffline');
  await a.context().setOffline(true);
  await expect(pill(a)).toHaveText(/Offline/);
  await pause(1_000);
  await searchReady(a);
  await box.pressSequentially('when does the plane arrive', { delay: 70 });
  await expect(search.getByRole('option').first()).toContainText('Trip plan', { timeout: 30_000 });
  await pause(1_500);
  await box.press('Enter');
  await pause(3_000);

  await say('end');
  await pause(6_000);
  const lastWait = voiceFree - elapsed();
  if (lastWait > 0) await pause(lastWait * 1000);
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
