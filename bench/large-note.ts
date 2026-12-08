/**
 * M7 box 1 (D59): how a large note behaves. For each size, seeds a note of generated text blocks
 * into IndexedDB (as the app stores notes), then opens it in a fresh page load and measures:
 *
 *   openMs       navigation start to the whole note rendered, editable and painted
 *   keystrokeMs  a key press to the next paint, typing in the middle of the note
 *
 * Needs a local-only e2e build (the test hook, and no sync server, as production runs today; an
 * empty VITE_SYNC_URL in the environment overrides the one in .env):
 *   VITE_SYNC_URL= KNITPAD_TEST_HOOK=1 npm run build -w @knitpad/web
 *   npm run preview -w @knitpad/web
 *   npm run bench:large-note        (BENCH_RUNS=5 by default, BENCH_URL to change the server)
 *
 * Numbers from this script are the only large-note numbers the docs may quote (CLAUDE.md).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { cpus, platform, release, totalmem } from 'node:os';
import { join } from 'node:path';
import { chromium, type Page } from '@playwright/test';

const RUNS = Number(process.env['BENCH_RUNS'] ?? '5');
const URL = (process.env['BENCH_URL'] ?? 'http://localhost:4173').replace(/\/$/, '');
const SIZES = [1_000, 10_000];
const WORKSPACE = 'benchLargeNoteWorkspace';
/** Typed in the middle of the note, one key every 60 ms. */
const TYPED = ' and then the team measured it again carefully';
const END = 'End of the large note.';

interface Hook {
  seedLargeNote(options: {
    workspaceId: string;
    blocks: number;
    seed: number;
    title: string;
  }): Promise<string>;
}

interface Measured {
  __kpOpenMs?: number;
  __kpKeys?: number[];
}

function percentile(values: number[], p: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Math.round((sorted[index] ?? NaN) * 10) / 10;
}

function summary(values: number[]) {
  return { median: percentile(values, 50), p95: percentile(values, 95), samples: values.length };
}

/**
 * Before the app loads: watch the editor until its last block is the note's end marker and it is
 * editable, then wait for the next paint (a frame, then a task after it) and record the time.
 * Plain JavaScript in a string: it runs in the page, and this script is type-checked for Node.
 */
const WATCH_OPEN = `
  (() => {
    const end = ${JSON.stringify(END)};
    const observer = new MutationObserver(() => {
      const editor = document.getElementById('note-content');
      if (editor === null || editor.getAttribute('contenteditable') !== 'true') return;
      // TipTap may keep an empty paragraph after the last block.
      const last = editor.lastElementChild;
      if (last?.textContent !== end && last?.previousElementSibling?.textContent !== end) return;
      observer.disconnect();
      requestAnimationFrame(() => {
        const channel = new MessageChannel();
        channel.port1.onmessage = () => { window.__kpOpenMs = performance.now(); };
        channel.port2.postMessage(null);
      });
    });
    document.addEventListener('DOMContentLoaded', () => {
      observer.observe(document.body, { childList: true, subtree: true });
    });
  })();
`;

/** Records, for each key press, the time from the event to the paint after it. */
const WATCH_KEYS = `
  (() => {
    const samples = [];
    window.__kpKeys = samples;
    document.addEventListener('keydown', (event) => {
      const start = event.timeStamp;
      requestAnimationFrame(() => {
        const channel = new MessageChannel();
        channel.port1.onmessage = () => samples.push(performance.now() - start);
        channel.port2.postMessage(null);
      });
    }, { capture: true });
  })();
`;

async function measure(page: Page, blocks: number, run: number) {
  await page.goto(`${URL}/`);
  await page.waitForFunction(() => '__knitpad' in globalThis);
  const docId = await page.evaluate(
    (options) => (globalThis as unknown as { __knitpad: Hook }).__knitpad.seedLargeNote(options),
    { workspaceId: WORKSPACE, blocks, seed: 1000 + run, title: `Large note ${String(blocks)}` },
  );

  await page.addInitScript({ content: WATCH_OPEN });
  await page.goto(`${URL}/w/${WORKSPACE}/n/${docId}`);
  await page.waitForFunction(() => (globalThis as Measured).__kpOpenMs !== undefined, null, {
    timeout: 180_000,
  });
  const openMs = await page.evaluate(() => (globalThis as Measured).__kpOpenMs ?? NaN);

  // Type at the end of a paragraph in the middle of the note.
  const middle = page
    .locator('#note-content > p')
    .nth(Math.floor((await page.locator('#note-content > p').count()) / 2));
  await middle.scrollIntoViewIfNeeded();
  await middle.click();
  await page.keyboard.press('End');
  await page.evaluate(WATCH_KEYS);
  await page.keyboard.type(TYPED, { delay: 60 });
  await page.waitForTimeout(300);
  const keystrokeMs = await page.evaluate(() => (globalThis as Measured).__kpKeys ?? []);
  return { openMs, keystrokeMs };
}

const browser = await chromium.launch({ channel: 'msedge' });
const results = [];
for (const blocks of SIZES) {
  const open: number[] = [];
  const keys: number[] = [];
  const perRunKeyP95: number[] = [];
  for (let run = 0; run < RUNS; run += 1) {
    // A new context: empty storage, so each run seeds and opens its own note.
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();
    const result = await measure(page, blocks, run);
    await context.close();
    open.push(result.openMs);
    keys.push(...result.keystrokeMs);
    perRunKeyP95.push(percentile(result.keystrokeMs, 95));
    process.stdout.write(
      `${JSON.stringify({ blocks, run, openMs: Math.round(result.openMs), keyP95: percentile(result.keystrokeMs, 95) })}\n`,
    );
  }
  results.push({
    blocks,
    openMs: summary(open),
    keystrokeMs: summary(keys),
    keystrokeP95PerRun: perRunKeyP95,
  });
}
const version = browser.version();
await browser.close();

const date = new Date().toISOString();
const output = {
  benchmark: 'large-note',
  description:
    'Opening a large note and typing in it, served by `vite preview` on localhost, local-only ' +
    '(no sync server), the note seeded into IndexedDB before each run',
  date,
  runs: RUNS,
  unit: 'ms',
  notes: [
    'The note: generated prose blocks (large-note.ts), a heading every 25 blocks and a ' +
      'three-item list every 40, written in Yjs transactions of 100 blocks.',
    'openMs: from navigation start (the HTTP cache already holds the app) to the editor holding ' +
      'the whole note, editable, after the next paint.',
    `keystrokeMs: ${String(TYPED.length)} keys typed 60 ms apart at the end of a paragraph in ` +
      'the middle of the note; each sample runs from the keydown event to the paint after it (a ' +
      'frame, then a task). Summarised over every key of every run.',
    'The ARCHITECTURE targets for 10k blocks: open under 1.5 s on a mid-range laptop, keystroke ' +
      'to paint p95 under 50 ms.',
  ],
  results,
  machine: {
    platform: `${platform()} ${release()}`,
    cpu: cpus()[0]?.model ?? 'unknown',
    cores: cpus().length,
    memoryGiB: Math.round(totalmem() / 2 ** 30),
    browser: `Microsoft Edge ${version} (headless)`,
    node: process.version,
  },
};
mkdirSync('bench/results', { recursive: true });
const file = join('bench', 'results', `large-note-local-${date.slice(0, 10)}.json`);
writeFileSync(file, `${JSON.stringify(output, null, 2)}\n`);
process.stdout.write(`wrote ${file}\n`);
