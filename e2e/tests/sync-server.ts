import { spawn, type ChildProcess } from 'node:child_process';
import { appendFileSync, closeSync, mkdtempSync, openSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { E2E_JWT_SECRET, WEB_URL } from '../env.ts';

const repoRoot = path.resolve(import.meta.dirname, '..', '..');
const entry = path.join(repoRoot, 'apps', 'sync', 'src', 'index.ts');

/** A free TCP port on 127.0.0.1 (released right away; the server binds it moments later). */
function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address();
      probe.close(() => {
        if (address !== null && typeof address === 'object') resolve(address.port);
        else reject(new Error('no port'));
      });
    });
  });
}

// Starting the server from TypeScript source took 15 s on a busy Windows PC; allow plenty.
async function waitForHealth(url: string, timeoutMs = 60_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${url}/health`);
      if (response.ok) return;
    } catch {
      // Not listening yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`sync server at ${url} did not become healthy`);
}

/**
 * A sync server of the spec's own (M3, D45): a separate Node process on a free port, with its
 * documents in a SQLite file that survives `restart()`. Browsers reach it through the e2e
 * build's `knitpad:test-sync-url` override (main.tsx).
 */
export interface OwnSyncServer {
  readonly wsUrl: string;
  /** Kills the process (no graceful shutdown) and starts a new one on the same port and file. */
  readonly restart: () => Promise<void>;
  readonly kill: () => Promise<void>;
  readonly stop: () => Promise<void>;
  /** The server processes' output so far (stdout and stderr), for failure messages. */
  readonly log: () => string;
}

export async function startOwnSyncServer(): Promise<OwnSyncServer> {
  const port = await freePort();
  const dir = mkdtempSync(path.join(tmpdir(), 'knitpad-e2e-sync-'));
  const httpUrl = `http://127.0.0.1:${String(port)}`;
  const logPath = path.join(dir, 'server.log');
  let child: ChildProcess | null = null;

  async function start(): Promise<void> {
    const out = openSync(logPath, 'a');
    const started = spawn(process.execPath, [entry], {
      cwd: path.join(repoRoot, 'apps', 'sync'),
      env: {
        ...process.env,
        SYNC_HOST: '127.0.0.1',
        SYNC_PORT: String(port),
        LOG_LEVEL: 'info',
        JWT_SECRET: E2E_JWT_SECRET,
        DEV_AUTH: 'true',
        ALLOWED_ORIGINS: WEB_URL,
        SYNC_STORAGE: 'sqlite',
        SQLITE_PATH: path.join(dir, 'sync.sqlite'),
        NODE_ENV: 'test',
      },
      stdio: ['ignore', out, out],
    });
    closeSync(out);
    started.once('exit', (code, signal) => {
      // Only an exit this helper didn't ask for: it explains a refused connection later.
      if (child !== started) return;
      try {
        appendFileSync(
          logPath,
          `[e2e] sync server exited unexpectedly (code ${String(code)}, signal ${String(signal)})\n`,
        );
      } catch {
        // The directory is gone after stop().
      }
    });
    child = started;
    await waitForHealth(httpUrl);
  }

  async function kill(): Promise<void> {
    const running = child;
    child = null;
    if (running === null || running.exitCode !== null) return;
    await new Promise<void>((resolve) => {
      running.once('exit', () => resolve());
      running.kill('SIGKILL');
    });
  }

  await start();
  return {
    wsUrl: `ws://127.0.0.1:${String(port)}`,
    restart: async () => {
      await kill();
      await start();
    },
    kill,
    stop: async () => {
      await kill();
      rmSync(dir, { recursive: true, force: true });
    },
    log: () => {
      try {
        return readFileSync(logPath, 'utf8');
      } catch {
        return '(no log)';
      }
    },
  };
}
