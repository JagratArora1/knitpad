import { createId } from '@knitpad/shared';
import type { SqlExecutor } from '../db/sql.ts';
import { accountRepository } from './account-repository.ts';
import { hashPassword, randomToken } from './secrets.ts';

/**
 * The domain of every bench account: `.invalid` is reserved (RFC 2606), so no mail can reach it
 * and the address can't be anyone's.
 */
export const BENCH_EMAIL_DOMAIN = 'bench.knitpad.invalid';
export const BENCH_NAME = 'Bench';

/** A name a bench account may show to others: letters, digits, spaces and . ' -, 1 to 60. */
export function isBenchName(name: string): boolean {
  return /^[\p{L}\p{N}][\p{L}\p{N} .'-]{0,59}$/u.test(name);
}

/**
 * Creates a confirmed account with a fresh random password, without email, for the production
 * smoke run (D64). Only someone who can run code on the server can call it (bench-account CLI).
 */
export async function createBenchAccount(
  sql: SqlExecutor,
  options: { name?: string; now?: () => number } = {},
): Promise<{ email: string; password: string }> {
  const name = options.name ?? BENCH_NAME;
  if (!isBenchName(name)) throw new Error(`invalid bench account name: ${JSON.stringify(name)}`);
  const password = randomToken();
  const email = `bench-${createId(12).toLowerCase()}@${BENCH_EMAIL_DOMAIN}`;
  const user = await accountRepository(sql).createUser({
    id: createId(),
    email,
    displayName: name,
    passwordHash: await hashPassword(password),
    createdAt: (options.now ?? Date.now)(),
  });
  if (user === null) throw new Error('bench account address already taken');
  return { email, password };
}
