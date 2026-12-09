import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase } from '../db/open-database.ts';
import type { SqlDatabase } from '../db/sql.ts';
import { createLogger } from '../logger.ts';
import { createAuthService } from './auth-service.ts';
import {
  BENCH_EMAIL_DOMAIN,
  BENCH_NAME,
  createBenchAccount,
  isBenchName,
} from './bench-account.ts';
import { createOutbox } from './mailer.ts';

let db: SqlDatabase;
beforeEach(async () => {
  db = await openDatabase({ kind: 'sqlite', path: ':memory:' });
});
afterEach(async () => {
  await db.close();
});

describe('bench accounts (D64)', () => {
  it('signs in with the printed password, under an address no mail can reach', async () => {
    const outbox = createOutbox();
    const service = createAuthService({
      db,
      mailer: outbox,
      appUrl: 'https://app.example.test',
      logger: createLogger({ logLevel: 'silent' }),
    });
    const first = await createBenchAccount(db);
    const second = await createBenchAccount(db);
    expect(first.email).toMatch(new RegExp(`^bench-[a-z0-9_-]{12}@${BENCH_EMAIL_DOMAIN}$`));
    expect(first.password).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(second.email).not.toBe(first.email);
    expect(second.password).not.toBe(first.password);

    const signedIn = await service.signIn(first);
    expect(signedIn.ok && signedIn.session.user).toMatchObject({
      email: first.email,
      name: BENCH_NAME,
    });
    expect((await service.signIn({ ...first, password: second.password })).ok).toBe(false);
    await service.idle();
    expect(outbox.messages()).toEqual([]);
  });

  it('takes a name others will see, and refuses one that could disguise itself', async () => {
    const service = createAuthService({
      db,
      mailer: createOutbox(),
      appUrl: 'https://app.example.test',
      logger: createLogger({ logLevel: 'silent' }),
    });
    const named = await createBenchAccount(db, { name: 'Jagrat' });
    const signedIn = await service.signIn(named);
    expect(signedIn.ok && signedIn.session.user.name).toBe('Jagrat');
    for (const bad of ['', ' leading', 'a‮b', 'x'.repeat(61), '<b>', 'line\nbreak']) {
      expect(isBenchName(bad)).toBe(false);
      await expect(createBenchAccount(db, { name: bad })).rejects.toThrow(
        /invalid bench account name/,
      );
    }
    expect(isBenchName("Ada O'Brien-Lovelace Jr.")).toBe(true);
  });
});
