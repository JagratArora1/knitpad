import type fc from 'fast-check';

/** The test process's environment; this package has no Node types. */
const env: Record<string, string | undefined> =
  (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};

/**
 * fast-check settings for this package's property tests, the same as the web app's
 * (apps/web/src/test/property.ts, D42): `FC_RUNS` runs per property (default 100; CI 200), and
 * `FC_SEED` with `FC_PATH` replay a failure.
 */
export function propertyParams<T>(): fc.Parameters<T> {
  const runs = Number.parseInt(env['FC_RUNS'] ?? '', 10);
  const seed = Number.parseInt(env['FC_SEED'] ?? '', 10);
  const path = env['FC_PATH'];
  return {
    numRuns: Number.isInteger(runs) && runs > 0 ? runs : 100,
    ...(Number.isInteger(seed) ? { seed } : {}),
    ...(path === undefined || path === '' ? {} : { path }),
  };
}
