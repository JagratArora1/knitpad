import type fc from 'fast-check';

/** The test process's environment; the web tsconfig has no Node types. */
const env: Record<string, string | undefined> =
  (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};

/** Runs per property when `FC_RUNS` is unset (CI sets 200). */
export const DEFAULT_RUNS = 100;

/**
 * fast-check settings shared by the property suites (M3, D42).
 *
 * - `FC_RUNS`: runs per property (default 100; CI 200).
 * - `FC_SEED` and `FC_PATH`: replay a failure. fast-check prints both in the error message
 *   ("seed: …, path: …"), so a failing CI run can be reproduced locally with the same values.
 */
export function propertyParams<T>(): fc.Parameters<T> {
  const runs = Number.parseInt(env['FC_RUNS'] ?? '', 10);
  const seed = Number.parseInt(env['FC_SEED'] ?? '', 10);
  const path = env['FC_PATH'];
  return {
    numRuns: Number.isInteger(runs) && runs > 0 ? runs : DEFAULT_RUNS,
    ...(Number.isInteger(seed) ? { seed } : {}),
    ...(path === undefined || path === '' ? {} : { path }),
  };
}
