import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase } from '../db/open-database.ts';
import type { SqlDatabase } from '../db/sql.ts';
import { createLogger } from '../logger.ts';
import {
  createAuthService,
  RESET_LINK_TTL_MS,
  SIGN_UP_LINK_TTL_MS,
  type AuthService,
} from './auth-service.ts';
import { createOutbox, type Outbox } from './mailer.ts';

const APP = 'https://app.example.test';
const PASSWORD = 'correct horse battery';

let db: SqlDatabase;
let outbox: Outbox;
let clock: number;
let service: AuthService;

beforeEach(async () => {
  db = await openDatabase({ kind: 'sqlite', path: ':memory:' });
  clock = 1_800_000_000_000;
  outbox = createOutbox(() => clock);
  service = createAuthService({
    db,
    mailer: outbox,
    appUrl: APP,
    logger: createLogger({ logLevel: 'silent' }),
    now: () => clock,
  });
});

afterEach(async () => {
  await service.idle();
  await db.close();
});

/** The token in the last email's link to `path`. */
async function lastLink(path: string): Promise<string> {
  await service.idle();
  const mail = outbox.messages().at(-1);
  const match = new RegExp(`${APP}${path}\\?token=([A-Za-z0-9_-]{43})`).exec(mail?.text ?? '');
  if (match?.[1] === undefined) throw new Error(`no ${path} link in the last email`);
  return match[1];
}

async function signedUp(email = 'ada@example.test', password = PASSWORD) {
  await service.signUp({ email, password, name: 'Ada' });
  const session = await service.verifyEmail(await lastLink('/verify-email'));
  if (session === null) throw new Error('verification failed');
  return session;
}

describe('sign-up', () => {
  it('creates the account only once its emailed link is used, then signs in', async () => {
    await service.signUp({ email: 'ada@example.test', password: PASSWORD, name: 'Ada' });
    expect((await service.signIn({ email: 'ada@example.test', password: PASSWORD })).ok).toBe(
      false,
    );
    const mail = outbox.messages().at(-1);
    expect(mail).toMatchObject({
      to: 'ada@example.test',
      subject: 'Confirm your email for knitpad',
    });
    // A name typed by whoever signed up never appears in the email (it may not be the owner).
    expect(mail?.text).not.toContain('Ada');

    const session = await service.verifyEmail(await lastLink('/verify-email'));
    expect(session?.user).toMatchObject({ email: 'ada@example.test', name: 'Ada' });
    expect(session?.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect((await service.userForSession(session?.token ?? ''))?.email).toBe('ada@example.test');
    expect((await service.signIn({ email: 'ada@example.test', password: PASSWORD })).ok).toBe(true);
  });

  it('answers the same for a taken address, and tells its owner instead', async () => {
    await signedUp();
    const before = outbox.messages().length;
    await service.signUp({ email: 'ada@example.test', password: 'another password!', name: 'X' });
    await service.idle();
    const mails = outbox.messages();
    expect(mails).toHaveLength(before + 1);
    expect(mails.at(-1)).toMatchObject({ subject: 'You already have a knitpad account' });
    expect(mails.at(-1)?.text).toContain(`${APP}/sign-in`);
    // The old password still works; the new one never took effect.
    expect((await service.signIn({ email: 'ada@example.test', password: PASSWORD })).ok).toBe(true);
    expect(
      (await service.signIn({ email: 'ada@example.test', password: 'another password!' })).ok,
    ).toBe(false);
  });

  it("gives nothing to someone who signs up first with another person's address", async () => {
    // The attacker's link goes to the owner's inbox and is never used.
    await service.signUp({ email: 'ada@example.test', password: 'attacker password', name: 'X' });
    const attackerLink = await lastLink('/verify-email');
    // The owner signs up later with their own password and uses their own link.
    await service.signUp({ email: 'ada@example.test', password: PASSWORD, name: 'Ada' });
    expect(await service.verifyEmail(await lastLink('/verify-email'))).not.toBeNull();
    expect((await service.signIn({ email: 'ada@example.test', password: PASSWORD })).ok).toBe(true);
    expect(
      (await service.signIn({ email: 'ada@example.test', password: 'attacker password' })).ok,
    ).toBe(false);
    // Other pending sign-ups for the address are gone.
    expect(await service.verifyEmail(attackerLink)).toBeNull();
  });

  it('accepts a link once, and not after 24 hours', async () => {
    await service.signUp({ email: 'ada@example.test', password: PASSWORD, name: 'Ada' });
    const link = await lastLink('/verify-email');
    await service.signUp({ email: 'bo@example.test', password: PASSWORD, name: 'Bo' });
    const late = await lastLink('/verify-email');
    expect(await service.verifyEmail(link)).not.toBeNull();
    expect(await service.verifyEmail(link)).toBeNull();
    clock += SIGN_UP_LINK_TTL_MS;
    expect(await service.verifyEmail(late)).toBeNull();
  });
});

describe('sign-in and sessions', () => {
  it('refuses a wrong password and an unknown address the same way', async () => {
    await signedUp();
    expect(
      await service.signIn({ email: 'ada@example.test', password: 'wrong password!' }),
    ).toEqual({ ok: false });
    expect(await service.signIn({ email: 'nobody@example.test', password: PASSWORD })).toEqual({
      ok: false,
    });
  });

  it('ends a session on sign-out, and after 30 days', async () => {
    const first = await signedUp();
    const result = await service.signIn({ email: 'ada@example.test', password: PASSWORD });
    if (!result.ok) throw new Error('sign-in failed');
    await service.signOut(first.token);
    expect(await service.userForSession(first.token)).toBeNull();
    expect(await service.userForSession(result.session.token)).not.toBeNull();
    clock = result.session.expiresAt;
    expect(await service.userForSession(result.session.token)).toBeNull();
  });
});

describe('password reset', () => {
  it('sets a new password, signs out every other session, and works once', async () => {
    const old = await signedUp();
    await service.requestPasswordReset('ada@example.test');
    const token = await lastLink('/reset-password');
    const session = await service.resetPassword(token, 'a brand new password');
    expect(session?.user.email).toBe('ada@example.test');
    expect(await service.userForSession(old.token)).toBeNull();
    expect(await service.userForSession(session?.token ?? '')).not.toBeNull();
    expect(
      (await service.signIn({ email: 'ada@example.test', password: 'a brand new password' })).ok,
    ).toBe(true);
    expect((await service.signIn({ email: 'ada@example.test', password: PASSWORD })).ok).toBe(
      false,
    );
    expect(await service.resetPassword(token, 'yet another password')).toBeNull();
  });

  it('sends nothing for an unknown address, and links expire after an hour', async () => {
    await signedUp();
    const before = outbox.messages().length;
    await service.requestPasswordReset('nobody@example.test');
    await service.idle();
    expect(outbox.messages()).toHaveLength(before);
    await service.requestPasswordReset('ada@example.test');
    const token = await lastLink('/reset-password');
    clock += RESET_LINK_TTL_MS;
    expect(await service.resetPassword(token, 'a brand new password')).toBeNull();
  });

  it('only the newest link works', async () => {
    await signedUp();
    await service.requestPasswordReset('ada@example.test');
    const first = await lastLink('/reset-password');
    await service.requestPasswordReset('ada@example.test');
    const second = await lastLink('/reset-password');
    expect(await service.resetPassword(first, 'a brand new password')).toBeNull();
    expect(await service.resetPassword(second, 'a brand new password')).not.toBeNull();
  });
});

describe('Google sign-in', () => {
  const profile = { subject: 'google-123', email: 'ada@example.test', name: 'Ada L.' };

  it('creates an account without a password, then finds it by its Google id', async () => {
    const first = await service.signInWithGoogle(profile);
    expect(first.user).toMatchObject({ email: 'ada@example.test', name: 'Ada L.' });
    // The address changed at Google: the link by subject still finds the same account.
    const again = await service.signInWithGoogle({ ...profile, email: 'ada@new.example.test' });
    expect(again.user.id).toBe(first.user.id);
    // No password was ever set, so password sign-in can't succeed.
    expect((await service.signIn({ email: 'ada@example.test', password: '' })).ok).toBe(false);
  });

  it('links to the account that already has the verified address', async () => {
    const password = await signedUp();
    const google = await service.signInWithGoogle(profile);
    expect(google.user.id).toBe(password.user.id);
    expect((await service.signIn({ email: 'ada@example.test', password: PASSWORD })).ok).toBe(true);
  });

  it('names an account after the address when Google gives no name', async () => {
    const session = await service.signInWithGoogle({ ...profile, name: null });
    expect(session.user.name).toBe('ada');
  });
});

describe('publishing a workspace', () => {
  it('makes the publisher its owner; again is fine; anyone else is refused', async () => {
    const ada = await signedUp('ada@example.test');
    const bo = await signedUp('bo@example.test');
    expect(await service.publishWorkspace(ada.user.id, 'workspace-1')).toEqual({
      status: 'created',
      role: 'owner',
    });
    expect(await service.publishWorkspace(ada.user.id, 'workspace-1')).toEqual({
      status: 'member',
      role: 'owner',
    });
    expect(await service.publishWorkspace(bo.user.id, 'workspace-1')).toEqual({ status: 'taken' });
    expect(await service.roleIn('workspace-1', ada.user.id)).toBe('owner');
    expect(await service.roleIn('workspace-1', bo.user.id)).toBeNull();
    expect(await service.membershipsOf(ada.user.id)).toEqual([
      { workspaceId: 'workspace-1', role: 'owner' },
    ]);
  });
});
