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
