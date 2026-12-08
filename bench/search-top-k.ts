/**
 * M6 box 3 (D57): search at 10k chunks. Stores 100 notes × 100 blocks with random unit vectors in
 * the browser's IndexedDB, then times writing them, reading them back into one matrix, brute-force
 * top-k over it, and real searches through the app's search worker (the query is embedded by the
 * real model). Writes medians and p95s with machine details to bench/results/.
 *
 * Needs the e2e build (it has the `window.__knitpad` probes):
 *   KNITPAD_TEST_HOOK=1 npm run build -w @knitpad/web
 *   npm run preview -w @knitpad/web
 *   npm run bench:search                (BENCH_RUNS=5 by default, BENCH_URL to change the server)
 *
 * Numbers from this script are the only search-latency numbers the docs may quote (CLAUDE.md).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { cpus, platform, release, totalmem } from 'node:os';
import { join } from 'node:path';
import { chromium } from '@playwright/test';
import { SEARCH_DEVICE, SEARCH_MODEL } from '../apps/web/src/features/search/models.ts';

const RUNS = Number(process.env['BENCH_RUNS'] ?? '5');
const URL = process.env['BENCH_URL'] ?? 'http://localhost:4173/';
const DOCS = 100;
const CHUNKS_PER_DOC = 100;
const K = 10;
const QUERIES = [
  'when is the launch review meeting',
  'groceries to buy on the way home',
  'load test for the sync server',
  'who owns the release checklist',
  'pricing for teams',
  'offline banner copy',
  'notes from the design critique',
  'interview questions for the frontend role',
  'travel plans for the conference',
  'bugs to fix before the demo',
  'ideas for the onboarding flow',
];

interface BenchResult {
  chunks: number;
  dims: number;
  writeMs: number;
  loadMs: number;
  topKMs: number[];
  coldSearchMs: number;
  warmSearchMs: number[];
}

interface Hook {
  searchBench(options: {
    docs: number;
    chunksPerDoc: number;
    queries: string[];
    k: number;
    seed: number;
  }): Promise<BenchResult>;
}

function percentile(values: number[], p: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Math.round((sorted[index] ?? NaN) * 100) / 100;
}

function summary(values: number[]) {
  return { median: percentile(values, 50), p95: percentile(values, 95), samples: values.length };
}

const browser = await chromium.launch({ channel: 'msedge' });
const runs: BenchResult[] = [];
for (let run = 0; run < RUNS; run += 1) {
  // A new context has an empty IndexedDB: each run writes the index afresh.
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(URL);
  await page.waitForFunction(() => '__knitpad' in globalThis);
  const result = await page.evaluate(
    (options) => (globalThis as unknown as { __knitpad: Hook }).__knitpad.searchBench(options),
    { docs: DOCS, chunksPerDoc: CHUNKS_PER_DOC, queries: QUERIES, k: K, seed: 20261208 },
  );
  await context.close();
  runs.push(result);
  process.stdout.write(
    `${JSON.stringify({ run, ...result, topKMs: summary(result.topKMs), warmSearchMs: summary(result.warmSearchMs) })}\n`,
  );
}
const version = browser.version();
await browser.close();

const date = new Date().toISOString();
const output = {
  benchmark: 'search-top-k',
  description:
    'Search over 10,000 chunks (100 notes × 100 blocks, random unit vectors): IndexedDB write ' +
    'and read, brute-force top-k, and searches through the app’s search worker with the real ' +
    'query embedding, served by `vite preview` on localhost',
  date,
  runs: RUNS,
  unit: 'ms',
  setup: {
    chunks: runs[0]?.chunks ?? NaN,
    dims: runs[0]?.dims ?? NaN,
    k: K,
    model: SEARCH_MODEL.name,
    device: SEARCH_DEVICE,
    queries: QUERIES.length,
  },
  notes: [
    'write: every note’s chunks and vectors written to IndexedDB, one transaction per note, ' +
      'per run (a summary over runs).',
    'load: reading the workspace’s 10k chunks and vectors back and filling one matrix, on the ' +
      'main thread (the worker does the same on its first search).',
    'topK: the brute-force scan alone, per query, on the main thread (summary over every query ' +
      'of every run).',
    'coldSearch: the first search in a fresh worker whose model is loaded: reading the index, ' +
      'embedding the query (the first embedding includes warm-up work) and ranking.',
    'warmSearch: later searches in that worker: embedding the query and ranking.',
  ],
  results: {
    writeMs: summary(runs.map((run) => run.writeMs)),
    loadMs: summary(runs.map((run) => run.loadMs)),
    topKMs: summary(runs.flatMap((run) => run.topKMs)),
    coldSearchMs: summary(runs.map((run) => run.coldSearchMs)),
    warmSearchMs: summary(runs.flatMap((run) => run.warmSearchMs)),
  },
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
const file = join('bench', 'results', `search-top-k-local-${date.slice(0, 10)}.json`);
writeFileSync(file, `${JSON.stringify(output, null, 2)}\n`);
process.stdout.write(`wrote ${file}\n`);
