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

describe('share links (D50)', () => {
  async function owned() {
    const owner = await signedUp('owner@example.test');
    await service.publishWorkspace(owner.user.id, 'workspace-1');
    return owner.user.id;
  }

  /** Adds a member directly (inviting members isn't a feature yet). */
  async function member(email: string, role: 'editor' | 'viewer'): Promise<string> {
    const session = await signedUp(email);
    await db.run(
      'INSERT INTO memberships (workspace_id, user_id, role, created_at) VALUES (?, ?, ?, ?)',
      ['workspace-1', session.user.id, role, clock],
    );
    return session.user.id;
  }

  it('lets owners and editors create links; never viewers or strangers', async () => {
    const ownerId = await owned();
    const editorId = await member('ed@example.test', 'editor');
    const viewerId = await member('vi@example.test', 'viewer');
    const stranger = (await signedUp('st@example.test')).user.id;
    const input = { permission: 'view' as const, expiresInDays: null };
    expect(await service.createShareLink(ownerId, 'workspace-1', input)).not.toBeNull();
    expect(await service.createShareLink(editorId, 'workspace-1', input)).not.toBeNull();
    expect(await service.createShareLink(viewerId, 'workspace-1', input)).toBeNull();
    expect(await service.createShareLink(stranger, 'workspace-1', input)).toBeNull();
    expect(await service.listShareLinks(viewerId, 'workspace-1')).toBeNull();
    expect(await service.revokeShareLink(stranger, 'workspace-1', 'x')).toBe('forbidden');
  });

  it('stores only the hash of a 256-bit token, and grants view or edit, never owner', async () => {
    const ownerId = await owned();
    const view = await service.createShareLink(ownerId, 'workspace-1', {
      permission: 'view',
      expiresInDays: null,
    });
    const edit = await service.createShareLink(ownerId, 'workspace-1', {
      permission: 'edit',
      expiresInDays: null,
    });
    expect(view?.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const stored = await db.all<{ token_hash: string }>('SELECT token_hash FROM share_links');
    expect(stored.map((row) => row.token_hash)).not.toContain(view?.token);
    expect((await service.redeemShareLink(view?.token ?? ''))?.role).toBe('viewer');
    expect((await service.redeemShareLink(edit?.token ?? ''))?.role).toBe('editor');
    expect(await service.redeemShareLink('x'.repeat(43))).toBeNull();
    expect(await service.shareRole(edit?.link.id ?? '', 'workspace-1')).toBe('editor');
    // A link works only for its own workspace.
    expect(await service.shareRole(edit?.link.id ?? '', 'workspace-2')).toBeNull();
  });

  it('stops working when it expires or is revoked, and drops off the list', async () => {
    const ownerId = await owned();
    const week = await service.createShareLink(ownerId, 'workspace-1', {
      permission: 'view',
      expiresInDays: 7,
    });
    const forever = await service.createShareLink(ownerId, 'workspace-1', {
      permission: 'edit',
      expiresInDays: null,
    });
    if (week === null || forever === null) throw new Error('links not created');
    expect(week.link.expiresAt).toBe(clock + 7 * 24 * 60 * 60 * 1000);
    // Made in the same instant here, so listed by id: compare as sets.
    const listed = (await service.listShareLinks(ownerId, 'workspace-1'))?.map((l) => l.id);
    expect([...(listed ?? [])].sort()).toEqual([week.link.id, forever.link.id].sort());

    expect(await service.revokeShareLink(ownerId, 'workspace-1', forever.link.id)).toBe('revoked');
    expect(await service.revokeShareLink(ownerId, 'workspace-1', forever.link.id)).toBe(
      'not-found',
    );
    expect(await service.redeemShareLink(forever.token)).toBeNull();
    expect(await service.shareRole(forever.link.id, 'workspace-1')).toBeNull();

    clock = week.link.expiresAt ?? 0;
    expect(await service.redeemShareLink(week.token)).toBeNull();
    expect(await service.shareRole(week.link.id, 'workspace-1')).toBeNull();
    expect(await service.listShareLinks(ownerId, 'workspace-1')).toEqual([]);
  });
});

describe('deleting an account (D63)', () => {
  it('removes the user, their owned workspaces and every row of theirs; nobody else loses a thing', async () => {
    const ada = await signedUp('ada@example.test');
    const bea = await signedUp('bea@example.test');
    await service.publishWorkspace(ada.user.id, 'ada-ws-0001');
    await service.publishWorkspace(ada.user.id, 'ada-ws-0002');
    await service.publishWorkspace(bea.user.id, 'bea-ws-0001');
    // Ada is an editor in Bea's workspace and made a link there; Bea is a viewer in Ada's.
    await db.run(
      'INSERT INTO memberships (workspace_id, user_id, role, created_at) VALUES (?, ?, ?, ?)',
      ['bea-ws-0001', ada.user.id, 'editor', clock],
    );
    await db.run(
      'INSERT INTO memberships (workspace_id, user_id, role, created_at) VALUES (?, ?, ?, ?)',
      ['ada-ws-0001', bea.user.id, 'viewer', clock],
    );
    const input = { permission: 'view' as const, expiresInDays: null };
    expect(await service.createShareLink(ada.user.id, 'bea-ws-0001', input)).not.toBeNull();
    expect(await service.createShareLink(bea.user.id, 'bea-ws-0001', input)).not.toBeNull();
    await service.requestPasswordReset('ada@example.test');
    await service.signUp({ email: 'ada@example.test', password: PASSWORD, name: 'Again' });

    expect(await service.deleteAccount(ada.user.id)).toEqual({
      workspaceIds: ['ada-ws-0001', 'ada-ws-0002'],
    });

    expect(await service.userForSession(ada.token)).toBeNull();
    expect((await service.signIn({ email: 'ada@example.test', password: PASSWORD })).ok).toBe(
      false,
    );
    const count = async (query: string, params: string[]) =>
      (await db.all<{ n: unknown }>(query, params)).map((row) => Number(row.n))[0];
    for (const table of ['sessions', 'password_resets', 'memberships', 'share_links']) {
      const column = table === 'share_links' ? 'created_by' : 'user_id';
      expect(
        await count(`SELECT count(*) AS n FROM ${table} WHERE ${column} = ?`, [ada.user.id]),
      ).toBe(0);
    }
    expect(
      await count('SELECT count(*) AS n FROM workspaces WHERE owner_id = ?', [ada.user.id]),
    ).toBe(0);
    expect(
      await count('SELECT count(*) AS n FROM pending_signups WHERE email = ?', [
        'ada@example.test',
      ]),
    ).toBe(0);
    // Bea keeps her account, workspace and link, and is no longer in Ada's deleted workspace.
    expect(await service.membershipsOf(bea.user.id)).toEqual([
      { workspaceId: 'bea-ws-0001', role: 'owner' },
    ]);
    expect(await service.listShareLinks(bea.user.id, 'bea-ws-0001')).toHaveLength(1);
    expect(await service.userForSession(bea.token)).not.toBeNull();
    // Deleting again finds nobody.
    expect(await service.deleteAccount(ada.user.id)).toBeNull();
  });
});
