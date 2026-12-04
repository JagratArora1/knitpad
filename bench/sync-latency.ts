/**
 * Sync latency over localhost (M2): time from an edit on client A to the same edit observed on
 * client B, through a real sync server. Writes p50/p95 (and more) with machine details to
 * bench/results/. Run: `npm run bench:sync-latency` (N=1000 by default, BENCH_N to change).
 *
 * Numbers from this script are the only latency numbers the docs may quote (CLAUDE.md, Don'ts).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { cpus, platform, release, totalmem } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { HocuspocusProvider } from '@hocuspocus/provider';
import * as Y from 'yjs';
import { issueConnectToken } from '../apps/sync/src/auth/connect-token.ts';
import { loadConfig } from '../apps/sync/src/config.ts';
import { openDatabase } from '../apps/sync/src/db/open-database.ts';
import { createLogger } from '../apps/sync/src/logger.ts';
import { createSyncServer } from '../apps/sync/src/server.ts';
import { createSqliteStore } from '../apps/sync/src/store/sqlite-store.ts';

const N = Number(process.env['BENCH_N'] ?? '1000');
const WARMUP = 20;
const WORKSPACE = 'bench-workspace';
const DOC = `ws/${WORKSPACE}/note/latency-0001`;
const SECRET = ['bench', 'only', 'secret', 'not', 'used', 'anywhere', 'else'].join('-');

function connect(
  url: string,
  token: string,
): Promise<{ doc: Y.Doc; provider: HocuspocusProvider }> {
  const doc = new Y.Doc();
  return new Promise((resolve) => {
    const provider = new HocuspocusProvider({
      url,
      name: DOC,
      document: doc,
      token,
      onSynced: () => resolve({ doc, provider }),
    });
  });
}

function percentile(sorted: number[], p: number): number {
  const index = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, index)] ?? Number.NaN;
}

const round = (ms: number) => Math.round(ms * 1000) / 1000;

const config = loadConfig({
  SYNC_HOST: '127.0.0.1',
  SYNC_PORT: '0',
  LOG_LEVEL: 'silent',
  JWT_SECRET: SECRET,
  // The clients use grant tokens for one workspace, which only DEV_AUTH honours (D48).
  DEV_AUTH: 'true',
});
const server = createSyncServer(config, createLogger(config), {
  store: createSqliteStore(':memory:'),
  db: await openDatabase({ kind: 'sqlite', path: ':memory:' }),
});
const { port } = await server.start();
const url = `ws://127.0.0.1:${String(port)}`;
const token = (sub: string) => issueConnectToken({ sub, ws: WORKSPACE, role: 'editor' }, SECRET);

const a = await connect(url, await token('bench-a'));
const b = await connect(url, await token('bench-b'));
const textA = a.doc.getText('content');
const textB = b.doc.getText('content');

/** One edit on A, resolved when B has applied it; returns the elapsed milliseconds. */
function roundTrip(i: number): Promise<number> {
  return new Promise((resolve) => {
    const marker = `${String(i)};`;
    const start = performance.now();
    const onChange = (): void => {
      if (!textB.toJSON().endsWith(marker)) return;
      textB.unobserve(onChange);
      resolve(performance.now() - start);
    };
    textB.observe(onChange);
    textA.insert(textA.length, marker);
  });
}

for (let i = 0; i < WARMUP; i++) await roundTrip(-1 - i);
const samples: number[] = [];
for (let i = 0; i < N; i++) samples.push(await roundTrip(i));

a.provider.destroy();
b.provider.destroy();
await server.stop();

const sorted = [...samples].sort((x, y) => x - y);
const mean = samples.reduce((sum, x) => sum + x, 0) / samples.length;
const cpu = cpus()[0];
const result = {
  benchmark: 'sync-latency-local',
  description: 'Edit on client A to observed on client B, one sync server, localhost, sequential',
  date: new Date().toISOString(),
  n: N,
  warmup: WARMUP,
  unit: 'ms',
  p50: round(percentile(sorted, 50)),
  p95: round(percentile(sorted, 95)),
  p99: round(percentile(sorted, 99)),
  min: round(sorted[0] ?? Number.NaN),
  max: round(sorted.at(-1) ?? Number.NaN),
  mean: round(mean),
  machine: {
    platform: `${platform()} ${release()}`,
    cpu: cpu?.model.trim() ?? 'unknown',
    cores: cpus().length,
    memoryGiB: Math.round(totalmem() / 1024 ** 3),
    node: process.version,
  },
  versions: { yjs: '13.6.33', hocuspocus: '4.8.0' },
};

const dir = join(import.meta.dirname, 'results');
mkdirSync(dir, { recursive: true });
const file = join(dir, `sync-latency-local-${result.date.slice(0, 10)}.json`);
writeFileSync(file, `${JSON.stringify(result, null, 2)}\n`);
// eslint-disable-next-line no-console -- a command-line benchmark reports to its terminal
console.log(
  `n=${String(N)} p50=${String(result.p50)} ms p95=${String(result.p95)} ms p99=${String(result.p99)} ms -> ${file}`,
);
