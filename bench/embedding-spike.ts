/**
 * M6 spike (PLAN M6 box 1, D56): load each candidate embedding model in a real browser through the
 * app's own search worker, on WebGPU and on WebAssembly, and measure download size, first-load
 * time (cold HTTP cache) and warm-load time (HTTP cache filled), plus embedding times. Writes
 * medians and p95s with machine details to bench/results/.
 *
 * Needs the e2e build (it has the `window.__knitpad` probe) with every candidate's files:
 *   KNITPAD_ALL_MODELS=1 KNITPAD_TEST_HOOK=1 npm run build -w @knitpad/web
 *   npm run preview -w @knitpad/web
 *   npm run bench:embedding            (BENCH_RUNS=5 by default, BENCH_URL to change the server)
 *
 * WebGPU runs use the installed Microsoft Edge (Playwright's bundled headless shell has no
 * adapter); WebAssembly runs use the same browser with the device forced to `wasm`.
 * Numbers from this script are the only embedding numbers the docs may quote (CLAUDE.md).
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { cpus, platform, release, totalmem } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { chromium, type Page } from '@playwright/test';
import {
  CANDIDATE_MODELS,
  modelFileUrl,
  type EmbeddingModel,
  type ModelFile,
  type WeightsKind,
} from '../apps/web/src/features/search/models.ts';

const RUNS = Number(process.env['BENCH_RUNS'] ?? '5');
const URL = process.env['BENCH_URL'] ?? 'http://localhost:4173/';

interface ProbeResult {
  device: 'webgpu' | 'wasm';
  stats: { modelBytes: number; runtimeMs: number; filesMs: number; sessionMs: number };
  readyMs: number;
  batchMs: number[];
  vectors: number[][];
}

interface Hook {
  embeddingProbe(options: {
    model: string;
    weights: WeightsKind;
    device: 'webgpu' | 'wasm';
    batches: string[][];
  }): Promise<ProbeResult>;
}

const QUERY = 'when is the launch review meeting';
/** 32 block-sized passages (one paragraph each), like the blocks of a note. */
const PASSAGES = Array.from({ length: 32 }, (_, i) =>
  [
    `Paragraph ${String(i + 1)} of the planning notes.`,
    'We agreed to move the launch review to Thursday so the design team can finish the onboarding flow,',
    'and the sync server load test has to pass with two hundred clients before anyone signs off.',
    'Open questions: pricing for teams, the offline banner copy, and who owns the release checklist.',
  ].join(' '),
);

const CONFIGS: { device: 'webgpu' | 'wasm'; weights: WeightsKind }[] = [
  { device: 'wasm', weights: 'int8' },
  { device: 'webgpu', weights: 'int8' },
  { device: 'webgpu', weights: 'fp16' },
];

function percentile(values: number[], p: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Math.round((sorted[index] ?? NaN) * 10) / 10;
}

function summary(values: number[]) {
  return { median: percentile(values, 50), p95: percentile(values, 95) };
}

async function probe(page: Page, model: EmbeddingModel, config: (typeof CONFIGS)[number]) {
  return page.evaluate(
    (args) => (globalThis as unknown as { __knitpad: Hook }).__knitpad.embeddingProbe(args),
    {
      model: model.name,
      weights: config.weights,
      device: config.device,
      batches: [[QUERY], [QUERY], PASSAGES],
    },
  );
}

function gzipBytes(file: string): number {
  return gzipSync(readFileSync(file)).length;
}

const wasmDir = join('apps', 'web', 'dist', 'assets');
/** The two runtimes' WebAssembly in the build, raw and gzipped (WebGPU uses `asyncify`). */
const runtimeWasm = readdirSync(wasmDir)
  .filter((name) => name.endsWith('.wasm'))
  .map((name) => ({
    // Without the content hash: `ort-wasm-simd-threaded` or `ort-wasm-simd-threaded.asyncify`.
    file: name.replace(/-\w+\.wasm$/, ''),
    bytes: readFileSync(join(wasmDir, name)).length,
    gzipBytes: gzipBytes(join(wasmDir, name)),
  }));

const browser = await chromium.launch({ channel: 'msedge' });
const results = [];
for (const model of CANDIDATE_MODELS) {
  for (const config of CONFIGS) {
    const cold: number[] = [];
    const warm: number[] = [];
    const session: number[] = [];
    const firstQuery: number[] = [];
    const query: number[] = [];
    const perPassage: number[] = [];
    let device = '';
    let modelBytes = 0;
    for (let run = 0; run < RUNS; run += 1) {
      // A new context has an empty HTTP cache: the first probe is a first visit.
      const context = await browser.newContext();
      const page = await context.newPage();
      await page.goto(URL);
      await page.waitForFunction(() => '__knitpad' in globalThis);
      const first = await probe(page, model, config);
      const second = await probe(page, model, config);
      await context.close();
      device = first.device;
      modelBytes = first.stats.modelBytes;
      cold.push(first.readyMs);
      warm.push(second.readyMs);
      session.push(second.stats.sessionMs);
      firstQuery.push(second.batchMs[0] ?? NaN);
      query.push(second.batchMs[1] ?? NaN);
      perPassage.push((second.batchMs[2] ?? NaN) / PASSAGES.length);
    }
    const onDisk = (file: ModelFile) =>
      join('apps', 'web', 'public', ...modelFileUrl(model, file).split('/'));
    const files = [model.tokenizer, model.tokenizerConfig, model.weights[config.weights]];
    const runtime = runtimeWasm.find((wasm) =>
      config.device === 'webgpu' ? wasm.file.includes('asyncify') : !wasm.file.includes('.'),
    );
    const row = {
      model: model.name,
      device,
      weights: config.weights,
      // What a first visit downloads: the model's files and the runtime's WebAssembly.
      downloadBytes: {
        model: modelBytes,
        modelGzip: files.reduce((sum, file) => sum + gzipBytes(onDisk(file)), 0),
        runtimeWasm: runtime?.bytes ?? NaN,
        runtimeWasmGzip: runtime?.gzipBytes ?? NaN,
      },
      firstLoadMs: summary(cold),
      warmLoadMs: summary(warm),
      sessionCreateMs: summary(session),
      firstQueryMs: summary(firstQuery),
      queryMs: summary(query),
      perPassageMsInBatchOf32: summary(perPassage),
    };
    results.push(row);
    process.stdout.write(`${JSON.stringify(row)}\n`);
  }
}
const version = browser.version();
await browser.close();

const date = new Date().toISOString();
const output = {
  benchmark: 'embedding-spike',
  description:
    'First load (empty HTTP cache), warm load (HTTP cache filled) and embedding times of each ' +
    'candidate model in the app’s search worker, served by `vite preview` on localhost',
  date,
  runs: RUNS,
  unit: 'ms (bytes for downloads)',
  notes: [
    'Download bytes are the files a first visit fetches, raw and gzipped (gzip -6, Node zlib).',
    'Served over localhost, so load times hold no network transfer: they are fetching from a ' +
      'local server, compiling the WebAssembly and creating the model session. On a real ' +
      'connection, transfer time comes on top; it was not measured.',
    'firstLoad: a new browser context (empty HTTP cache); warmLoad: a second worker in the same ' +
      'context. Each load starts a fresh worker, which compiles the WebAssembly again.',
    'Embedding times are the worker’s own time for one batch; firstQuery includes warm-up work.',
  ],
  runtimeWasm,
  results,
  machine: {
    platform: `${platform()} ${release()}`,
    cpu: cpus()[0]?.model ?? 'unknown',
    cores: cpus().length,
    memoryGiB: Math.round(totalmem() / 2 ** 30),
    gpu: 'Intel(R) UHD Graphics (WebGPU adapter: intel gen-9)',
    browser: `Microsoft Edge ${version} (headless)`,
    node: process.version,
  },
  versions: { 'onnxruntime-web': '1.31.1', '@huggingface/tokenizers': '0.2.0' },
};
mkdirSync('bench/results', { recursive: true });
const file = join('bench', 'results', `embedding-spike-local-${date.slice(0, 10)}.json`);
writeFileSync(file, `${JSON.stringify(output, null, 2)}\n`);
process.stdout.write(`wrote ${file}\n`);
