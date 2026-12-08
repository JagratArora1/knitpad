/**
 * M7 box 4 (D60): sync latency with N clients on one document, through a real sync server on
 * localhost (the deployed run waits for M8). For each N, two scenarios:
 *
 *   sequential  one edit at a time, by each client in turn: the time from the edit to each other
 *               client applying it, and to the last of them applying it
 *   concurrent  every client edits 5 times a second for 5 s, all at once (N people typing
 *               together): the time from each edit to each other client applying it
 *
 * Every client runs in this one Node process, as does the server, so a sample includes the time
 * other clients took to apply the same update on the same thread: at large N the numbers are an
 * upper bound for clients on separate machines. Run: `npm run bench:sync-fanout`.
 *
 * Numbers from this script are the only multi-client latency numbers the docs may quote.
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

const SIZES = (process.env['BENCH_CLIENTS'] ?? '2,10,25,50').split(',').map(Number);
const ROUNDS = Number(process.env['BENCH_ROUNDS'] ?? '200');
const WARMUP = 20;
const RATE_PER_CLIENT = 5;
const DURATION_MS = 5000;
const WORKSPACE = 'bench-workspace';
const SECRET = ['bench', 'only', 'secret', 'not', 'used', 'anywhere', 'else'].join('-');

interface Edit {
  c: number;
  s: number;
}

interface Client {
  doc: Y.Doc;
  provider: HocuspocusProvider;
  edits: Y.Array<Edit>;
}

function percentile(sorted: number[], p: number): number {
  const index = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, index)] ?? Number.NaN;
}

const round = (ms: number) => Math.round(ms * 100) / 100;

function summary(samples: number[]) {
  const sorted = [...samples].sort((a, b) => a - b);
  return {
    p50: round(percentile(sorted, 50)),
    p95: round(percentile(sorted, 95)),
    p99: round(percentile(sorted, 99)),
    max: round(sorted.at(-1) ?? Number.NaN),
    samples: sorted.length,
  };
}

const config = loadConfig({
  SYNC_HOST: '127.0.0.1',
  SYNC_PORT: '0',
  LOG_LEVEL: 'warn',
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

function connect(name: string, user: string): Promise<Client> {
  return issueConnectToken({ sub: user, ws: WORKSPACE, role: 'editor' }, SECRET).then(
    (token) =>
      new Promise((resolve) => {
        const doc = new Y.Doc();
        const provider = new HocuspocusProvider({
          url,
          name,
          document: doc,
          token,
          onSynced: () => resolve({ doc, provider, edits: doc.getArray<Edit>('edits') }),
        });
      }),
  );
}

/** Calls `onEdit` for every edit another client made, as this client applies it. */
function onRemoteEdits(client: Client, onEdit: (edit: Edit, at: number) => void): () => void {
  const observer = (event: Y.YArrayEvent<Edit>): void => {
    if (event.transaction.local) return;
    const at = performance.now();
    for (const item of event.changes.added) {
      for (const edit of item.content.getContent() as Edit[]) onEdit(edit, at);
    }
  };
  client.edits.observe(observer);
  return () => client.edits.unobserve(observer);
}

async function sequential(clients: Client[]) {
  const perReceiver: number[] = [];
  const toAll: number[] = [];
  const sentAt = new Map<number, number>();
  let waiting = 0;
  let roundDone: (() => void) | null = null;
  let lastArrival = 0;
  let measuring = false;
  const stops = clients.map((client) =>
    onRemoteEdits(client, (edit, at) => {
      const sent = sentAt.get(edit.s);
      if (sent === undefined) return;
      if (measuring) perReceiver.push(at - sent);
      lastArrival = Math.max(lastArrival, at);
      waiting -= 1;
      if (waiting === 0) roundDone?.();
    }),
  );
  for (let i = 0; i < WARMUP + ROUNDS; i++) {
    measuring = i >= WARMUP;
    const writer = clients[i % clients.length];
    if (writer === undefined) throw new Error('no clients');
    waiting = clients.length - 1;
    const done = new Promise<void>((resolve) => {
      roundDone = resolve;
    });
    const start = performance.now();
    sentAt.set(i, start);
    writer.edits.push([{ c: i % clients.length, s: i }]);
    await done;
    if (measuring) toAll.push(lastArrival - start);
  }
  for (const stop of stops) stop();
  return { perReceiver: summary(perReceiver), toAll: summary(toAll) };
}

async function concurrent(clients: Client[]) {
  const samples: number[] = [];
  const sentAt = new Map<string, number>();
  const expected = new Map<string, number>();
  let outstanding = 0;
  let allArrived: (() => void) | null = null;
  const stops = clients.map((client) =>
    onRemoteEdits(client, (edit, at) => {
      const key = `${String(edit.c)}:${String(edit.s)}`;
      const sent = sentAt.get(key);
      if (sent === undefined) return;
      samples.push(at - sent);
      const left = (expected.get(key) ?? 1) - 1;
      expected.set(key, left);
      if (left === 0) {
        outstanding -= 1;
        if (outstanding === 0) allArrived?.();
      }
    }),
  );
  const interval = 1000 / RATE_PER_CLIENT;
  const end = performance.now() + DURATION_MS;
  const timers = clients.map((client, c) => {
    let seq = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = (): void => {
      if (performance.now() >= end) return;
      const key = `${String(c)}:${String(seq)}`;
      sentAt.set(key, performance.now());
      expected.set(key, clients.length - 1);
      outstanding += 1;
      client.edits.push([{ c, s: seq }]);
      seq += 1;
      timer = setTimeout(tick, interval);
    };
    // Spread the clients' first edits over one interval.
    timer = setTimeout(tick, (interval * c) / clients.length);
    return () => {
      clearTimeout(timer);
    };
  });
  await new Promise((resolve) => setTimeout(resolve, DURATION_MS + interval));
  for (const stop of timers) stop();
  if (outstanding > 0) {
    await new Promise<void>((resolve) => {
      allArrived = resolve;
    });
  }
  for (const stop of stops) stop();
  return {
    editsPerSecond: clients.length * RATE_PER_CLIENT,
    edits: sentAt.size,
    perReceiver: summary(samples),
  };
}

const results = [];
for (const n of SIZES) {
  const name = `ws/${WORKSPACE}/note/fanout-${String(n).padStart(4, '0')}`;
  const clients = await Promise.all(
    Array.from({ length: n }, (_, i) => connect(name, `bench-${String(i)}`)),
  );
  const seq = await sequential(clients);
  const conc = await concurrent(clients);
  for (const client of clients) client.provider.destroy();
  results.push({ clients: n, sequential: seq, concurrent: conc });
  process.stdout.write(
    `${JSON.stringify({ clients: n, seqToAllP95: seq.toAll.p95, concP95: conc.perReceiver.p95 })}\n`,
  );
}
await server.stop();

const date = new Date().toISOString();
const cpu = cpus()[0];
const output = {
  benchmark: 'sync-fanout-local',
  description:
    'N clients on one document through one sync server on localhost, server and clients in one ' +
    'Node process',
  date,
  unit: 'ms',
  setup: {
    rounds: ROUNDS,
    warmup: WARMUP,
    concurrentEditsPerClientPerSecond: RATE_PER_CLIENT,
    concurrentDurationMs: DURATION_MS,
    rateLimit: config.messageRate,
  },
  notes: [
    'sequential: one edit at a time, by each client in turn. perReceiver: the edit to one other ' +
      'client applying it, every receiver of every round. toAll: the edit to the last receiver.',
    'concurrent: every client pushes 5 edits a second for 5 s at once; perReceiver as above.',
    'Server and clients share one Node thread, so a sample includes other clients applying the ' +
      'same update: at large N this is an upper bound for clients on separate machines.',
    'An edit is one Y.Array push: the sync protocol, the server and Yjs, not the editor.',
  ],
  results,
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
const file = join(dir, `sync-fanout-local-${date.slice(0, 10)}.json`);
writeFileSync(file, `${JSON.stringify(output, null, 2)}\n`);
process.stdout.write(`wrote ${file}\n`);
