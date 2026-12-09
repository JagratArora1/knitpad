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

/**
 * Creates a confirmed account with a fresh random password, without email, for the production
 * smoke run (D64). Only someone who can run code on the server can call it (bench-account CLI).
 */
export async function createBenchAccount(
  sql: SqlExecutor,
  now: () => number = Date.now,
): Promise<{ email: string; password: string }> {
  const password = randomToken();
  const email = `bench-${createId(12).toLowerCase()}@${BENCH_EMAIL_DOMAIN}`;
  const user = await accountRepository(sql).createUser({
    id: createId(),
    email,
    displayName: BENCH_NAME,
    passwordHash: await hashPassword(password),
    createdAt: now(),
  });
  if (user === null) throw new Error('bench account address already taken');
  return { email, password };
}
