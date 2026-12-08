// Checks the web app's production build (`npm run check` runs it right after `npm run build`):
//
// 1. No end-to-end test hook (M3, D44), nor the dev-token sync path that only end-to-end builds
//    use (M4, D48). Builds made with KNITPAD_TEST_HOOK=1 (Playwright's) include `window.__knitpad`
//    and must never be deployed.
// 2. The bundle budget (M7, D59): the JavaScript the first page load needs (the entry and every
//    chunk it imports statically), and what the note editor, the board and the search worker add
//    when they load, gzipped, each under its budget. CI runs `check`, so a regression fails CI.
//
// Usage: node scripts/check-bundle.mjs [--save] [dist directory, default apps/web/dist]
//   --save  also writes the sizes to bench/results/bundle-size-<date>.json (D59)
import { mkdirSync, writeFileSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { cpus, platform, release } from 'node:os';
import path from 'node:path';
import { gzipSync } from 'node:zlib';

// The test hook, and the dev-token sync path that only e2e builds may use (D48).
const MARKERS = [
  '__knitpad',
  'knitpad-test-hook',
  'knitpad:test-sync-url',
  'knitpad:test-accounts',
  '/dev/token',
];

/**
 * Gzipped kB (1,000 bytes, as Vite reports them). `initial` is the first load's JavaScript; the
 * others are what each lazily loaded part adds to it, found by its chunk's file name. ARCHITECTURE,
 * Performance targets: the shell at most 200 kB. The others sit about 10% above their size when
 * the budget was set (D59), so a real regression fails and noise doesn't.
 */
const BUDGETS_KB = {
  initial: 200,
  initialCss: 12,
  'note-page': 160,
  'board-page': 22,
  'search.worker': 18,
};

const args = process.argv.slice(2);
const save = args.includes('--save');
const dist = path.resolve(args.find((arg) => !arg.startsWith('--')) ?? 'apps/web/dist');

/** Prints a line to stderr and exits with status 1. */
function fail(...lines) {
  process.stderr.write(`${lines.join('\n')}\n`);
  process.exit(1);
}

async function* files(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* files(full);
    else if (/\.(js|mjs|html)$/.test(entry.name)) yield full;
  }
}

async function checkNoTestHook() {
  let scanned = 0;
  const hits = [];
  try {
    for await (const file of files(dist)) {
      scanned += 1;
      const text = await readFile(file, 'utf8');
      for (const marker of MARKERS) {
        if (text.includes(marker)) hits.push(`  ${path.relative(dist, file)} contains "${marker}"`);
      }
    }
  } catch (error) {
    fail(`check-bundle: cannot read ${dist}: ${String(error)}`);
  }
  if (scanned === 0) fail(`check-bundle: no .js or .html files in ${dist}; build first`);
  if (hits.length > 0) {
    fail('check-bundle: the build contains the end-to-end test hook (D44):', ...hits);
  }
  return scanned;
}

const gzipped = new Map();
async function gzipBytes(file) {
  if (!gzipped.has(file)) gzipped.set(file, gzipSync(await readFile(file)).length);
  return gzipped.get(file);
}

/** Static imports in a built chunk: `import … from "./x.js"` and `import "./x.js"`, not `import()`. */
const STATIC_IMPORT = /\bfrom\s*["'](\.\/[^"']+\.js)["']|\bimport\s*["'](\.\/[^"']+\.js)["']/g;

/** A chunk and every chunk it imports statically, as absolute paths. */
async function closure(file, seen = new Set()) {
  if (seen.has(file)) return seen;
  seen.add(file);
  const text = await readFile(file, 'utf8');
  for (const match of text.matchAll(STATIC_IMPORT)) {
    await closure(path.join(path.dirname(file), match[1] ?? match[2]), seen);
  }
  return seen;
}

async function sum(set) {
  let bytes = 0;
  for (const file of set) bytes += await gzipBytes(file);
  return bytes;
}

async function checkBudget() {
  const html = await readFile(path.join(dist, 'index.html'), 'utf8');
  const assetPath = (href) => path.join(dist, href.replace(/^\//, ''));
  const scripts = [...html.matchAll(/<script[^>]*\bsrc="([^"]+\.js)"/g)].map((m) => m[1]);
  const preloads = [...html.matchAll(/<link[^>]*rel="modulepreload"[^>]*href="([^"]+)"/g)].map(
    (m) => m[1],
  );
  const styles = [...html.matchAll(/<link[^>]*rel="stylesheet"[^>]*href="([^"]+)"/g)].map(
    (m) => m[1],
  );
  if (scripts.length === 0) fail('check-bundle: index.html loads no script; build first');

  const initial = new Set();
  for (const href of [...scripts, ...preloads]) await closure(assetPath(href), initial);
  const assets = await readdir(path.join(dist, 'assets'));
  const sizes = {
    initial: await sum(initial),
    initialCss: await sum(new Set(styles.map(assetPath))),
  };
  const chunks = { initial: [...initial].map((file) => path.basename(file)).sort() };
  for (const name of Object.keys(BUDGETS_KB)) {
    if (name === 'initial' || name === 'initialCss') continue;
    const chunk = assets.find((file) => file.startsWith(`${name}-`) && file.endsWith('.js'));
    if (chunk === undefined) fail(`check-bundle: no ${name} chunk in ${dist}/assets`);
    const added = [...(await closure(path.join(dist, 'assets', chunk)))].filter(
      (file) => !initial.has(file),
    );
    sizes[name] = await sum(new Set(added));
    chunks[name] = added.map((file) => path.basename(file)).sort();
  }

  const over = [];
  const lines = [];
  for (const [name, budget] of Object.entries(BUDGETS_KB)) {
    const kB = Math.round(sizes[name] / 100) / 10;
    lines.push(`  ${name.padEnd(14)} ${String(kB).padStart(6)} kB of ${String(budget)} kB`);
    if (kB > budget) over.push(`  ${name}: ${String(kB)} kB, budget ${String(budget)} kB`);
  }
  if (over.length > 0) {
    fail('check-bundle: over the bundle budget (gzip, D59):', ...over, ...lines);
  }
  return { sizes, chunks, lines };
}

const scanned = await checkNoTestHook();
const budget = await checkBudget();
process.stdout.write(
  `check-bundle: ${String(scanned)} files, no test hook; gzipped, within budget:\n` +
    `${budget.lines.join('\n')}\n`,
);

if (save) {
  const date = new Date().toISOString();
  const kB = (bytes) => Math.round(bytes / 100) / 10;
  const output = {
    benchmark: 'bundle-size',
    description:
      'Gzipped JavaScript of the production web build: what the first page load needs, and what ' +
      'each lazily loaded part adds (scripts/check-bundle.mjs)',
    date,
    unit: 'kB (1,000 bytes), gzip at zlib’s default level',
    notes: [
      'initial: the entry script and the chunks index.html preloads, with everything they import ' +
        'statically. initialCss: the stylesheets index.html links.',
      'note-page, board-page, search.worker: the chunks that part imports statically, less those ' +
        'already in initial. The search model and the WebAssembly runtime (about 20 MB gzipped, ' +
        'D56) are fetched only when search first runs and are not counted here.',
    ],
    results: Object.fromEntries(
      Object.entries(BUDGETS_KB).map(([name, budgetKb]) => [
        name,
        { kB: kB(budget.sizes[name]), budgetKb },
      ]),
    ),
    chunks: budget.chunks,
    machine: {
      platform: `${platform()} ${release()}`,
      cpu: cpus()[0]?.model ?? 'unknown',
      node: process.version,
    },
  };
  mkdirSync('bench/results', { recursive: true });
  const file = path.join('bench', 'results', `bundle-size-${date.slice(0, 10)}.json`);
  writeFileSync(file, `${JSON.stringify(output, null, 2)}\n`);
  process.stdout.write(`wrote ${file}\n`);
}
