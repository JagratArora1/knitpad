/**
 * M6 box 6 (D58): how well search finds the right block, on a small labelled fixture
 * (bench/fixtures/search-relevance.json). Indexes the fixture's notes through the app's search
 * worker with the real model, runs every query, and reports recall@5 (the share of a query's
 * relevant blocks in its top five, averaged over queries), recall@1 and the mean reciprocal rank,
 * with each query's ranks. Writes them with machine details to bench/results/.
 *
 * Needs the e2e build (it has the `window.__knitpad` probes):
 *   KNITPAD_TEST_HOOK=1 npm run build -w @knitpad/web
 *   npm run preview -w @knitpad/web
 *   npm run bench:relevance            (BENCH_URL to change the server)
 *
 * The model is deterministic on WebAssembly, so one run is the result. Numbers from this script
 * are the only relevance numbers the docs may quote (CLAUDE.md).
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { cpus, platform, release, totalmem } from 'node:os';
import { join } from 'node:path';
import { chromium } from '@playwright/test';
import { SEARCH_DEVICE, SEARCH_MODEL } from '../apps/web/src/features/search/models.ts';

const URL = process.env['BENCH_URL'] ?? 'http://localhost:4173/';
const K = 5;
const WORKSPACE = 'relevance-workspace';

interface Fixture {
  notes: { id: string; title: string; blocks: string[] }[];
  queries: { query: string; relevant: [string, number][] }[];
}

interface Probe {
  results: { hits: { docName: string; kind: string; index: number; score: number }[] }[];
}

const fixture = JSON.parse(
  readFileSync(new globalThis.URL('fixtures/search-relevance.json', import.meta.url), 'utf8'),
) as Fixture;
const docName = (id: string) => `ws/${WORKSPACE}/note/${id}`;
const notes = fixture.notes.map((note) => ({
  docName: docName(note.id),
  chunks: [
    { kind: 'title' as const, index: -1, text: note.title },
    ...note.blocks.map((text, index) => ({ kind: 'block' as const, index, text })),
  ],
}));

const browser = await chromium.launch({ channel: 'msedge' });
const context = await browser.newContext();
const page = await context.newPage();
await page.goto(URL);
await page.waitForFunction(() => '__knitpad' in globalThis);
const probe = await page.evaluate(
  (options) =>
    (
      globalThis as unknown as { __knitpad: { searchProbe(o: unknown): Promise<Probe> } }
    ).__knitpad.searchProbe(options),
  { workspaceId: WORKSPACE, notes, queries: fixture.queries.map((q) => q.query), k: K },
);
const version = browser.version();
await browser.close();

const perQuery = fixture.queries.map((query, i) => {
  const hits = probe.results[i]?.hits ?? [];
  const keys = hits.map(
    (hit) => `${hit.docName}#${hit.kind === 'block' ? String(hit.index) : 'title'}`,
  );
  // 1-based rank of each relevant block in the top K, or null.
  const ranks = query.relevant.map(([note, block]) => {
    const at = keys.indexOf(`${docName(note)}#${String(block)}`);
    return at === -1 ? null : at + 1;
  });
  const found = ranks.filter((rank): rank is number => rank !== null);
  return {
    query: query.query,
    relevant: query.relevant.map(([note, block]) => `${note}#${String(block)}`),
    ranks,
    recall: found.length / query.relevant.length,
    reciprocalRank: found.length === 0 ? 0 : 1 / Math.min(...found),
    top: keys.map((key) => key.replace(`ws/${WORKSPACE}/note/`, '')),
  };
});
const mean = (values: number[]) =>
  Math.round((values.reduce((sum, v) => sum + v, 0) / values.length) * 1000) / 1000;

const date = new Date().toISOString();
const output = {
  benchmark: 'search-relevance',
  description:
    'Recall of the app’s search on a small labelled fixture (bench/fixtures/search-relevance.json): ' +
    'the notes are indexed and every query is run through the search worker with the real model',
  date,
  setup: {
    model: SEARCH_MODEL.name,
    device: SEARCH_DEVICE,
    k: K,
    notes: fixture.notes.length,
    blocks: fixture.notes.reduce((sum, note) => sum + note.blocks.length, 0),
    queries: fixture.queries.length,
  },
  notes: [
    'recallAt5: for each query, the share of its relevant blocks among the top 5 results, averaged.',
    'recallAt1: the same for the first result only. mrrAt5: the mean of 1 / the best relevant rank ' +
      '(0 when none is in the top 5).',
    'Titles are indexed too and can take a place in the top 5; they never count as relevant.',
    'A small fixture written for this project: a sanity check of the model and the chunking, ' +
      'not a general benchmark.',
  ],
  results: {
    recallAt5: mean(perQuery.map((q) => q.recall)),
    recallAt1: mean(perQuery.map((q) => (q.ranks.includes(1) ? 1 / q.relevant.length : 0))),
    mrrAt5: mean(perQuery.map((q) => q.reciprocalRank)),
  },
  perQuery,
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
const file = join('bench', 'results', `search-relevance-local-${date.slice(0, 10)}.json`);
writeFileSync(file, `${JSON.stringify(output, null, 2)}\n`);
process.stdout.write(`${JSON.stringify(output.results)}\nwrote ${file}\n`);
