/**
 * Reconnect sync time over localhost (M3, D46): client A goes offline while client B makes N edits
 * (and A makes 25 of its own); then A reconnects. Measures the time from A's `connect()` until
 * both have the same state vector, for N = 500 and N = 2000, R repetitions each, each on a fresh
 * document. Writes p50/p95 with machine details to bench/results/.
 * Run: `npm run bench:reconnect` (BENCH_R repetitions, default 10).
 *
 * Numbers from this script are the only reconnect numbers the docs may quote (CLAUDE.md, Don'ts).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { cpus, platform, release, totalmem } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { HocuspocusProvider, WebSocketStatus } from '@hocuspocus/provider';
import * as Y from 'yjs';
import { issueConnectToken } from '../apps/sync/src/auth/connect-token.ts';
import { loadConfig } from '../apps/sync/src/config.ts';
import { openDatabase } from '../apps/sync/src/db/open-database.ts';
import { createLogger } from '../apps/sync/src/logger.ts';
import { createSyncServer } from '../apps/sync/src/server.ts';
import { createSqliteStore } from '../apps/sync/src/store/sqlite-store.ts';

const R = Number(process.env['BENCH_R'] ?? '10');
const SIZES = [500, 2000] as const;
const OWN_EDITS = 25;
const WORKSPACE = 'bench-workspace';
const SECRET = ['bench', 'only', 'secret', 'not', 'used', 'anywhere', 'else'].join('-');

interface Client {
  doc: Y.Doc;
  provider: HocuspocusProvider;
}

function connect(url: string, name: string, token: string): Promise<Client> {
  const doc = new Y.Doc();
  return new Promise((resolve) => {
    const provider = new HocuspocusProvider({
      url,
      name,
      document: doc,
      token,
      onSynced: () => resolve({ doc, provider }),
    });
  });
}

/** Resolves when `check` is true, polling every millisecond (the measurement's resolution). */
async function until(check: () => boolean, timeoutMs = 60_000): Promise<void> {
  const deadline = performance.now() + timeoutMs;
  while (!check()) {
    if (performance.now() > deadline) throw new Error('timed out');
    await new Promise((resolve) => setTimeout(resolve, 1));
  }
}

/** `count` edits, one transaction each, like typing: mostly inserts, some deletes. */
function edit(client: Client, count: number, tag: string): void {
  const text = client.doc.getText('content');
  for (let i = 0; i < count; i += 1) {
    if (i % 5 === 4 && text.length > 3) text.delete((i * 7) % (text.length - 2), 2);
    else text.insert((i * 13) % (text.length + 1), `${tag}${String(i % 10)}`);
  }
}

const vector = (client: Client) => Y.encodeStateVector(client.doc).join(',');

function percentile(sorted: number[], p: number): number {
  const index = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, index)] ?? Number.NaN;
}

const round = (ms: number) => Math.round(ms * 1000) / 1000;

/** Share of CPU time all cores spent busy over `ms`: context for the numbers, not a control. */
async function busyPercent(ms = 2000): Promise<number> {
  const total = () =>
    cpus().reduce(
      (sum, cpu) => {
        const t = cpu.times;
        return {
          busy: sum.busy + t.user + t.nice + t.sys + t.irq,
          all: sum.all + t.user + t.nice + t.sys + t.irq + t.idle,
        };
      },
      { busy: 0, all: 0 },
    );
  const before = total();
  await new Promise((resolve) => setTimeout(resolve, ms));
  const after = total();
  return Math.round((100 * (after.busy - before.busy)) / (after.all - before.all));
}

const busyBefore = await busyPercent();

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

/** One run: returns the reconnect time and the size of what A was missing. */
async function run(size: number, id: string): Promise<{ ms: number; missingBytes: number }> {
  const name = `ws/${WORKSPACE}/note/${id}`;
  const a = await connect(url, name, await token('bench-a'));
  const b = await connect(url, name, await token('bench-b'));
  a.doc.getText('content').insert(0, 'shared start ');
  await until(() => !a.provider.hasUnsyncedChanges && vector(a) === vector(b));

  a.provider.disconnect();
  await until(
    () => a.provider.configuration.websocketProvider.status === WebSocketStatus.Disconnected,
  );
  edit(b, size, 'b');
  edit(a, OWN_EDITS, 'a');
  await until(() => !b.provider.hasUnsyncedChanges);
  const missingBytes = Y.encodeStateAsUpdate(b.doc, Y.encodeStateVector(a.doc)).length;

  const start = performance.now();
  await a.provider.connect();
  await until(() => vector(a) === vector(b));
  const ms = performance.now() - start;
  if (a.doc.getText('content').toJSON() !== b.doc.getText('content').toJSON()) {
    throw new Error(`run ${id}: texts differ after reconnecting`);
  }
  a.provider.destroy();
  b.provider.destroy();
  return { ms, missingBytes };
}

const results = [];
for (const size of SIZES) {
  await run(size, `warmup-${String(size)}`);
  const samples: number[] = [];
  let missingBytes = 0;
  for (let r = 0; r < R; r += 1) {
    const sample = await run(size, `reconnect-${String(size)}-${String(r).padStart(3, '0')}`);
    samples.push(sample.ms);
    missingBytes = sample.missingBytes;
  }
  const sorted = [...samples].sort((x, y) => x - y);
  results.push({
    remoteEdits: size,
    ownEdits: OWN_EDITS,
    repetitions: R,
    missingUpdateBytes: missingBytes,
    p50: round(percentile(sorted, 50)),
    p95: round(percentile(sorted, 95)),
    min: round(sorted[0] ?? Number.NaN),
    max: round(sorted.at(-1) ?? Number.NaN),
  });
}
await server.stop();
const busyAfter = await busyPercent();

const cpu = cpus()[0];
const result = {
  benchmark: 'reconnect-sync-local',
  description:
    'Client A offline while B makes N edits (A makes 25); time from A reconnecting to equal state vectors, localhost',
  date: new Date().toISOString(),
  unit: 'ms',
  results,
  machine: {
    platform: `${platform()} ${release()}`,
    cpu: cpu?.model.trim() ?? 'unknown',
    cores: cpus().length,
    memoryGiB: Math.round(totalmem() / 1024 ** 3),
    node: process.version,
    // Whole-machine CPU busy share in the 2 s before and after the runs (other programs included).
    busyPercentBefore: busyBefore,
    busyPercentAfter: busyAfter,
  },
  versions: { yjs: '13.6.33', hocuspocus: '4.8.0' },
};

const dir = join(import.meta.dirname, 'results');
mkdirSync(dir, { recursive: true });
const file = join(dir, `reconnect-sync-local-${result.date.slice(0, 10)}.json`);
writeFileSync(file, `${JSON.stringify(result, null, 2)}\n`);
for (const row of results) {
  // eslint-disable-next-line no-console -- a command-line benchmark reports to its terminal
  console.log(
    `N=${String(row.remoteEdits)} p50=${String(row.p50)} ms p95=${String(row.p95)} ms (${String(row.missingUpdateBytes)} bytes missing)`,
  );
}
// eslint-disable-next-line no-console -- a command-line benchmark reports to its terminal
console.log(`-> ${file}`);
