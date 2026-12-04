import { describe, expect, it } from 'vitest';
import {
  hashPassword,
  hashToken,
  pkceChallenge,
  purposeKey,
  randomToken,
  verifyPassword,
} from './secrets.ts';

describe('passwords', () => {
  it('hashes with argon2id in PHC form, salted, and verifies only the right password', async () => {
    const first = await hashPassword('correct horse battery');
    const second = await hashPassword('correct horse battery');
    expect(first).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$[A-Za-z0-9+/]+\$[A-Za-z0-9+/]+$/);
    expect(first).not.toBe(second);
    expect(await verifyPassword('correct horse battery', first)).toBe(true);
    expect(await verifyPassword('correct horse battery', second)).toBe(true);
    expect(await verifyPassword('correct horse batterY', first)).toBe(false);
    expect(await verifyPassword('', first)).toBe(false);
  });

  it('never matches a malformed hash, or one that asks for absurd parameters', async () => {
    const password = 'a long enough password';
    const good = await hashPassword(password);
    const [, , , , salt, hash] = good.split('$');
    const withCost = (cost: string) => `$argon2id$v=19$${cost}$${salt ?? ''}$${hash ?? ''}`;
    expect(await verifyPassword(password, withCost('m=19456,t=2,p=1'))).toBe(true);
    expect(await verifyPassword(password, 'not a hash')).toBe(false);
    expect(await verifyPassword(password, good.replace('argon2id', 'argon2i'))).toBe(false);
    expect(await verifyPassword(password, withCost('m=999999,t=2,p=1'))).toBe(false);
    expect(await verifyPassword(password, withCost('m=19456,t=0,p=1'))).toBe(false);
    expect(await verifyPassword(password, withCost('m=19456,t=2,p=9'))).toBe(false);
  });
});

describe('tokens', () => {
  it('makes 256-bit URL-safe tokens and stores only their SHA-256', () => {
    const token = randomToken();
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(randomToken()).not.toBe(token);
    expect(hashToken(token)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashToken(token)).toBe(hashToken(token));
    expect(hashToken('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });

  it('computes the PKCE S256 challenge from RFC 7636, appendix B', () => {
    expect(pkceChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).toBe(
      'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
    );
  });

  it('derives a different key for each purpose', () => {
    const secret = 'a secret that is long enough for the test';
    const a = purposeKey(secret, 'google-sign-in-state');
    expect(a).toHaveLength(32);
    expect(purposeKey(secret, 'google-sign-in-state')).toEqual(a);
    expect(purposeKey(secret, 'something-else')).not.toEqual(a);
  });
});
