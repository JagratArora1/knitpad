import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { startOwnSyncServer, type OwnSyncServer } from './sync-server.ts';
import { readNote, type NoteSnapshot } from './test-hook.ts';

// M3 (D45): three people edit one note offline, with overlapping changes, then reconnect in a
// random order; all three must end with the same document. The second test also restarts the
// sync server (killed, not shut down) while everyone is offline.

const TEXT = 'The quick brown fox jumps over the lazy dog';
const TEST_SYNC_URL_KEY = 'knitpad:test-sync-url';

interface Person {
  name: string;
  context: BrowserContext;
  page: Page;
}

/** A seeded shuffle (mulberry32), so a failing order can be replayed with E2E_SEED. */
function shuffled<T>(items: readonly T[], seed: number): T[] {
  let state = seed >>> 0;
  const random = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const out = [...items];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j] as T, out[i] as T];
  }
  return out;
}

async function person(browser: Browser, name: string, server: OwnSyncServer): Promise<Person> {
  const context = await browser.newContext();
  // The e2e build reads this before it starts syncing (main.tsx, D45).
  await context.addInitScript(
    ([key, url]) => {
      // Init scripts also run in the blank page a new tab starts on, where storage is off-limits.
      if (location.protocol === 'http:' || location.protocol === 'https:') {
        localStorage.setItem(key, url);
      }
    },
    [TEST_SYNC_URL_KEY, server.wsUrl] as const,
  );
  return { name, context, page: await context.newPage() };
}

const editor = (page: Page) => page.getByRole('textbox', { name: 'Note content' });
const pill = (page: Page) => page.getByRole('status').filter({ hasText: /synced|Offline/ });

/**
 * Selects the first occurrence of `text` in the editor, as a mouse drag would, or puts the caret
 * just before or after it. Two keyboard shortcuts proved unreliable here:
 * - arrow-key counting: other people's carets are inline widgets, each an extra arrow-key stop;
 * - Ctrl+End then Enter: ProseMirror reads a caret move from the browser's async
 *   `selectionchange` event, and under load Enter sometimes arrived first, splitting the line at
 *   the old caret (4 of 20 runs on 2026-12-02).
 * So the caret is always placed here, then the editor is given time to read it.
 */
async function select(
  page: Page,
  text: string,
  mode: 'range' | 'before' | 'after' = 'range',
): Promise<void> {
  await editor(page).focus();
  await page.evaluate(
    ([target, where]) => {
      const root = document.getElementById('note-content');
      if (root === null) throw new Error('no editor');
      // The editor's own text, without the name tags inside other people's carets.
      const nodes: Text[] = [];
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
        if (node.parentElement?.closest('.kp-caret') === null) nodes.push(node as Text);
      }
      const whole = nodes.map((node) => node.data).join('');
      const start = whole.indexOf(target);
      if (start < 0) throw new Error(`"${target}" is not in the editor`);
      const after = start + target.length;
      const [from, to] =
        where === 'range' ? [start, after] : where === 'before' ? [start, start] : [after, after];
      const locate = (offset: number): [Text, number] => {
        let seen = 0;
        for (const node of nodes) {
          if (offset <= seen + node.data.length) return [node, offset - seen];
          seen += node.data.length;
        }
        throw new Error('offset out of range');
      };
      const [startNode, startOffset] = locate(from);
      const [endNode, endOffset] = locate(to);
      document.getSelection()?.setBaseAndExtent(startNode, startOffset, endNode, endOffset);
    },
    [text, mode] as const,
  );
  // ProseMirror picks the selection up from the browser's selectionchange event.
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );
}

/** All copies, read in one go, once they are identical (every copy keeps syncing meanwhile). */
async function converged(people: Person[], seed: number): Promise<NoteSnapshot> {
  let latest: NoteSnapshot[] = [];
  await expect
    .poll(
      async () => {
        latest = await Promise.all(people.map((p) => readNote(p.page)));
        return new Set(latest.map((snapshot) => JSON.stringify(snapshot))).size;
      },
      { message: `copies differ (E2E_SEED=${String(seed)})`, timeout: 45_000 },
    )
    .toBe(1);
  const [first] = latest;
  if (first === undefined) throw new Error('no copies');
  return first;
}

async function scenario(browser: Browser, restartServer: boolean): Promise<void> {
  test.setTimeout(150_000);
  const seed = Number(process.env['E2E_SEED'] ?? Math.floor(Math.random() * 2 ** 31));
  test.info().annotations.push({ type: 'seed', description: `E2E_SEED=${String(seed)}` });
  const server = await startOwnSyncServer();
  // Every context this test opens, closed at the end (contexts made from `browser` outlive the
  // test otherwise, and keep reconnecting to a stopped server during the next one).
  const everyone: Person[] = [];
  const join = async (name: string) => {
    const p = await person(browser, name, server);
    everyone.push(p);
    return p;
  };
  let passed = false;
  try {
    const a = await join('A');
    const b = await join('B');
    const c = await join('C');
    const people = [a, b, c];

    // A writes the starting text; B and C open the note and get it.
    await a.page.goto('/');
    await a.page.getByRole('link', { name: 'Open my notes' }).click();
    await a.page.getByRole('button', { name: 'New note' }).click();
    // Type only once the title has focus: keystrokes sent earlier go nowhere (D50).
    await expect(a.page.getByRole('textbox', { name: 'Title' })).toBeFocused();
    await a.page.keyboard.type('Convergence');
    await a.page.keyboard.press('Enter');
    await a.page.keyboard.type(TEXT);
    await expect(pill(a.page)).toContainText('All changes synced');
    // Several browsers and servers share the machine: allow more than the 5 s default per wait.
    for (const p of [b, c]) {
      await p.page.goto(a.page.url());
      await expect(editor(p.page)).toContainText(TEXT, { timeout: 20_000 });
    }
    for (const p of people) {
      await expect(pill(p.page)).toContainText('All changes synced', { timeout: 20_000 });
    }

    // Everyone goes offline; the server may die meanwhile.
    for (const p of people) await p.context.setOffline(true);
    if (restartServer) await server.kill();

    // Overlapping edits. A: start of the text, and bold "quick".
    await select(a.page, 'The quick', 'before');
    await a.page.keyboard.type('A1 ');
    await select(a.page, 'quick');
    await a.page.keyboard.press('ControlOrMeta+b');
    // B: middle, delete "fox jumps", and a new line at the end.
    await select(b.page, 'fox', 'before');
    await b.page.keyboard.type('B2 ');
    await select(b.page, 'fox jumps');
    await b.page.keyboard.press('Backspace');
    await select(b.page, 'lazy dog', 'after');
    await b.page.keyboard.press('Enter');
    await b.page.keyboard.type('B line');
    // C: delete "jumps over" (overlaps B's delete), italic "lazy", and the end of the text.
    await select(c.page, 'jumps over');
    await c.page.keyboard.press('Backspace');
    await select(c.page, 'lazy');
    await c.page.keyboard.press('ControlOrMeta+i');
    await select(c.page, 'lazy dog', 'after');
    await c.page.keyboard.type(' C3');
    // Each person's own copy has their edits before anyone reconnects (read through the hook:
    // the editor's text would include other people's caret name tags).
    const text = async (p: Person) =>
      (await readNote(p.page)).json.content.replace(/<[^>]+>/g, ' ').replace(/ +/g, ' ');
    expect(await text(a)).toContain('A1 The quick brown fox jumps');
    expect(await text(b)).toContain('brown B2 over the lazy dog');
    expect(await text(b)).toContain('B line');
    expect(await text(c)).toContain('brown fox the lazy dog C3');
    for (const p of people) {
      await expect(pill(p.page)).toContainText(/Offline, \d+ changes? not synced/);
    }

    if (restartServer) await server.restart();
    // Reconnect one by one, in a seeded random order.
    for (const p of shuffled(people, seed)) {
      await p.context.setOffline(false);
      await expect(pill(p.page)).toContainText('All changes synced', { timeout: 30_000 });
    }

    const result = await converged(people, seed);
    const content = result.json.content;
    for (const piece of ['A1', 'B2', 'B line', 'C3', 'quick', 'lazy']) {
      expect(content, `E2E_SEED=${String(seed)}`).toContain(piece);
    }
    // Both deletes apply: "fox jumps" and "jumps over" are gone.
    expect(content).not.toContain('jumps');
    expect(content).not.toContain('over');

    // A fourth person, opening the note fresh, gets the same document from the server.
    const d = await join('D');
    await d.page.goto(a.page.url());
    await expect(editor(d.page)).toContainText('C3');
    await converged([...people, d], seed);
    passed = true;
  } finally {
    if (!passed) await attachCopies(everyone);
    for (const p of everyone) await p.context.close();
    await test.info().attach('sync-server.log', { body: server.log(), contentType: 'text/plain' });
    await server.stop();
  }
}

/** On failure: each person's URL, sync state and copy of the note, read through the hook. */
async function attachCopies(people: Person[]): Promise<void> {
  const lines: string[] = [];
  for (const p of people) {
    try {
      const sync = await p.page.evaluate(() =>
        JSON.stringify(
          (
            window as unknown as { __knitpad?: { syncState: () => unknown } }
          ).__knitpad?.syncState(),
        ),
      );
      const note = await readNote(p.page);
      lines.push(
        `${p.name} ${p.page.url()} sync=${sync} hash=${note.hash} content=${note.json.content}`,
      );
    } catch (error) {
      lines.push(`${p.name}: could not read (${String(error)})`);
    }
  }
  await test
    .info()
    .attach('copies.txt', { body: lines.join(String.fromCharCode(10)), contentType: 'text/plain' });
}

test('three people editing offline converge, whatever order they reconnect in', async ({
  browser,
}) => {
  await scenario(browser, false);
});

test('they converge when the sync server restarts while they are offline', async ({ browser }) => {
  await scenario(browser, true);
});
