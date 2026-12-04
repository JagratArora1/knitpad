// Asserts that the web app's production build carries no end-to-end test hook (M3, D44), nor
// the dev-token sync path that only end-to-end builds use (M4, D48).
// `npm run check` runs it right after `npm run build`; builds made with KNITPAD_TEST_HOOK=1
// (Playwright's) include `window.__knitpad` and must never be deployed.
//
// Usage: node scripts/check-bundle.mjs [dist directory, default apps/web/dist]
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

// The test hook, and the dev-token sync path that only e2e builds may use (D48).
const MARKERS = [
  '__knitpad',
  'knitpad-test-hook',
  'knitpad:test-sync-url',
  'knitpad:test-accounts',
  '/dev/token',
];
const dist = path.resolve(process.argv[2] ?? 'apps/web/dist');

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
process.stdout.write(`check-bundle: ${String(scanned)} files, no test hook\n`);
