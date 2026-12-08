import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

// M6 box 1 (D56): the search worker loads the model from this origin and embeds on the device,
// under the production Content-Security-Policy (apps/web/vercel.json), which must allow
// WebAssembly ('wasm-unsafe-eval') and nothing more. Playwright's headless Chromium has no WebGPU
// adapter, so this checks the WebAssembly fallback; the benchmark (bench/embedding-spike.ts)
// covers WebGPU in Edge.

interface VercelConfig {
  headers: { source: string; headers: { key: string; value: string }[] }[];
}

/** The production CSP, minus the HTTPS upgrade (the test server is plain HTTP on localhost). */
function productionCsp(): string {
  const config = JSON.parse(
    readFileSync(new URL('../../apps/web/vercel.json', import.meta.url), 'utf8'),
  ) as VercelConfig;
  const value = config.headers
    .flatMap((rule) => rule.headers)
    .find((header) => header.key === 'Content-Security-Policy')?.value;
  if (value === undefined) throw new Error('vercel.json has no Content-Security-Policy');
  return value.replace(/;\s*upgrade-insecure-requests/, '');
}

interface Probe {
  device: string;
  vectors: number[][];
}

function probe(page: Page, texts: string[], kind: 'query' | 'passage'): Promise<Probe> {
  return page.evaluate(
    ({ texts: batch, kind: textKind }) => {
      const hook = (
        window as unknown as {
          __knitpad?: {
            embeddingProbe(options: { batches: string[][]; kind: string }): Promise<Probe>;
          };
        }
      ).__knitpad;
      if (hook === undefined) throw new Error('window.__knitpad is missing from the e2e build');
      return hook.embeddingProbe({ batches: [batch], kind: textKind });
    },
    { texts, kind },
  );
}

const dot = (a: number[], b: number[]) => a.reduce((sum, x, i) => sum + x * (b[i] ?? 0), 0);

const PASSAGES = [
  'The launch review moved to Thursday afternoon.',
  'Buy oat milk, coffee beans and bread on the way home.',
  'The sync server needs a load test with two hundred clients.',
];

test('the search worker embeds on the device, and similar texts land close', async ({ page }) => {
  // Loading the model twice (passages, then a query) on WebAssembly: allow for a slow CI machine.
  test.setTimeout(90_000);
  const csp = productionCsp();
  // Every response, the worker's script included: a worker gets its CSP from its own response.
  await page.context().route('**/*', async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      headers: { ...response.headers(), 'content-security-policy': csp },
    });
  });
  await page.goto('/');
  await page.waitForFunction(() => '__knitpad' in window);

  const passages = await probe(page, PASSAGES, 'passage');
  expect(['wasm', 'webgpu']).toContain(passages.device);
  expect(passages.vectors).toHaveLength(3);
  for (const vector of passages.vectors) {
    expect(vector).toHaveLength(384);
    expect(dot(vector, vector)).toBeCloseTo(1, 4);
  }

  const [query] = (await probe(page, ['when is the launch review meeting?'], 'query')).vectors;
  if (query === undefined) throw new Error('no query vector');
  const scores = passages.vectors.map((vector) => dot(query, vector));
  expect(scores.indexOf(Math.max(...scores))).toBe(0);
});

interface SearchProbe {
  indexed: { skipped: boolean; embedded: number }[];
  results: { hits: { docName: string; index: number; text: string; score: number }[] }[];
}

interface ProbeNote {
  docName: string;
  chunks: { kind: 'title' | 'block'; index: number; text: string }[];
}

function searchProbe(page: Page, notes: ProbeNote[], queries: string[]): Promise<SearchProbe> {
  return page.evaluate(
    (options) => {
      const hook = (
        window as unknown as {
          __knitpad?: { searchProbe(options: unknown): Promise<SearchProbe> };
        }
      ).__knitpad;
      if (hook === undefined) throw new Error('window.__knitpad is missing from the e2e build');
      return hook.searchProbe(options);
    },
    { workspaceId: 'workspace-e2e', notes, queries, k: 3 },
  );
}

const PLANS = 'ws/workspace-e2e/note/note-plans';
const ERRANDS = 'ws/workspace-e2e/note/note-errands';

test('the index lives in IndexedDB, and an edit re-embeds only the changed block', async ({
  page,
}) => {
  // M6 boxes 2 and 3 (D57): two workers in a row, each loading the model on WebAssembly.
  test.setTimeout(120_000);
  await page.goto('/');
  await page.waitForFunction(() => '__knitpad' in window);

  const plans: ProbeNote = {
    docName: PLANS,
    chunks: [
      { kind: 'title', index: -1, text: 'Plans' },
      { kind: 'block', index: 0, text: 'The launch review moved to Thursday afternoon.' },
      {
        kind: 'block',
        index: 1,
        text: 'The sync server needs a load test with two hundred clients.',
      },
    ],
  };
  const errands: ProbeNote = {
    docName: ERRANDS,
    chunks: [{ kind: 'block', index: 0, text: 'Buy oat milk, coffee beans and bread.' }],
  };
  const first = await searchProbe(page, [plans, errands], ['when is the launch review meeting?']);
  expect(first.indexed).toEqual([
    { skipped: false, embedded: 3 },
    { skipped: false, embedded: 1 },
  ]);
  expect(first.results[0]?.hits[0]).toMatchObject({ docName: PLANS, index: 0 });

  // A new worker (as after a reload) finds the index on disk: the unchanged note is skipped, and
  // the edited one embeds just its changed block.
  const edited: ProbeNote = {
    ...plans,
    chunks: plans.chunks.map((chunk) =>
      chunk.index === 1 ? { ...chunk, text: 'The sync server passed its load test.' } : chunk,
    ),
  };
  const second = await searchProbe(page, [edited, errands], ['groceries to pick up']);
  expect(second.indexed).toEqual([
    { skipped: false, embedded: 1 },
    { skipped: true, embedded: 0 },
  ]);
  expect(second.results[0]?.hits[0]).toMatchObject({ docName: ERRANDS, index: 0 });
});
