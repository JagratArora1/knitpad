import { can, createId, roleForShareLink, type Role, type SharePermission } from '@knitpad/shared';
import type { SqlDatabase } from '../db/sql.ts';
import type { Logger } from '../logger.ts';
import {
  accountRepository,
  isLive,
  type Membership,
  type ShareLink,
  type User,
} from './account-repository.ts';
import type { GoogleProfile } from './google.ts';
import { MAILS, type Mail, type Mailer } from './mailer.ts';
import {
  dummyPasswordHash,
  hashPassword,
  hashToken,
  randomToken,
  verifyPassword,
} from './secrets.ts';

export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const SIGN_UP_LINK_TTL_MS = 24 * 60 * 60 * 1000;
export const RESET_LINK_TTL_MS = 60 * 60 * 1000;
/** How long a share link may last, in days; null for no expiry (D50). */
export const SHARE_EXPIRY_DAYS = [1, 7, 30] as const;
export type ShareExpiryDays = (typeof SHARE_EXPIRY_DAYS)[number];
const DAY_MS = 24 * 60 * 60 * 1000;

/** What the browser may know about the signed-in person. */
export interface PublicUser {
  id: string;
  email: string;
  name: string;
}

export interface NewSession {
  /** The cookie value. Only its hash is stored. */
  token: string;
  expiresAt: number;
  user: PublicUser;
}

export type SignInResult = { ok: true; session: NewSession } | { ok: false };

export type PublishResult =
  { status: 'created'; role: Role } | { status: 'member'; role: Role } | { status: 'taken' };

export function publicUser(user: User): PublicUser {
  return { id: user.id, email: user.email, name: user.displayName };
}

/** The name a Google account gets when its profile has none: the address's local part. */
function fallbackName(email: string): string {
  return email.split('@')[0]?.slice(0, 80) ?? 'knitpad user';
}

/**
 * The account rules (M4, D48), as plain functions over the database and a mailer, so they are
 * tested without HTTP. Inputs are already validated (auth-routes.ts parses them with zod); emails
 * arrive lower-cased.
 *
 * - Sign-up never reveals whether an address has an account: the response is the same, and the
 *   address gets either a confirmation link or an "you already have an account" note.
 * - A sign-up becomes a user only when its own link is used, with the password typed in that
 *   sign-up, so registering someone else's address first gains nothing.
 * - Sign-in compares against a dummy hash when there is no password, so it takes as long either way.
 * - A password reset signs the account out everywhere.
 * - Google links to an existing account with the same (verified) address.
 */
export function createAuthService(options: {
  db: SqlDatabase;
  mailer: Mailer;
  /** The web app's origin, for links in emails. */
  appUrl: string;
  logger: Logger;
  now?: () => number;
}) {
  const { db, mailer, appUrl, logger } = options;
  const now = options.now ?? Date.now;
  const repo = accountRepository(db);
  const sending = new Set<Promise<void>>();

  /** Sends in the background, so the response time doesn't depend on which mail was sent. */
  function deliver(kind: string, mail: Mail): void {
    const sent = mailer.send(mail).catch((error: unknown) => {
      // The kind, not the address or the link: both are personal or secret.
      logger.error({ err: error, mail: kind }, 'email not sent');
    });
    sending.add(sent);
    void sent.finally(() => sending.delete(sent));
  }

  function link(path: string, token: string): string {
    const url = new URL(path, appUrl);
    url.searchParams.set('token', token);
    return url.toString();
  }

  async function startSession(
    tx: ReturnType<typeof accountRepository>,
    user: User,
  ): Promise<NewSession> {
    const token = randomToken();
    const createdAt = now();
    const expiresAt = createdAt + SESSION_TTL_MS;
    await tx.createSession({ tokenHash: hashToken(token), userId: user.id, createdAt, expiresAt });
    return { token, expiresAt, user: publicUser(user) };
  }

  return {
    async signUp(input: { email: string; password: string; name: string }): Promise<void> {
      // Hash first, whether or not the address has an account, so timing reveals nothing.
      const passwordHash = await hashPassword(input.password);
      const existing = await repo.userByEmail(input.email);
      if (existing !== null) {
        deliver(
          'account-exists',
          MAILS.accountExists(input.email, new URL('/sign-in', appUrl).toString()),
        );
        return;
      }
      const token = randomToken();
      const createdAt = now();
      await repo.createPendingSignUp({
        tokenHash: hashToken(token),
        email: input.email,
        displayName: input.name,
        passwordHash,
        createdAt,
        expiresAt: createdAt + SIGN_UP_LINK_TTL_MS,
      });
      deliver('verify-email', MAILS.verifyEmail(input.email, link('/verify-email', token)));
    },

    /** Uses a sign-up link: creates the account (or finds it) and signs in. Null if dead. */
    async verifyEmail(token: string): Promise<NewSession | null> {
      return db.transaction(async (sql) => {
        const tx = accountRepository(sql);
        const pending = await tx.consumePendingSignUp(hashToken(token), now());
        if (pending === null) return null;
        // An account may have appeared since (another link, or Google). The person proved the
        // address, so they are signed in to it; the pending password is not applied to it.
        const user =
          (await tx.userByEmail(pending.email)) ??
          (await tx.createUser({
            id: createId(),
            email: pending.email,
            displayName: pending.displayName,
            passwordHash: pending.passwordHash,
            createdAt: now(),
          }));
        if (user === null) throw new Error('account vanished while it was being created');
        await tx.deletePendingSignUpsFor(pending.email);
        return startSession(tx, user);
      });
    },

    async signIn(input: { email: string; password: string }): Promise<SignInResult> {
      const user = await repo.userByEmail(input.email);
      const hash = user?.passwordHash ?? (await dummyPasswordHash());
      const matches = await verifyPassword(input.password, hash);
      if (user === null || user.passwordHash === null || !matches) return { ok: false };
      return { ok: true, session: await startSession(repo, user) };
    },

    /** The signed-in user for a session cookie, or null. */
    userForSession(token: string): Promise<User | null> {
      return repo.sessionUser(hashToken(token), now());
    },

    async signOut(token: string): Promise<void> {
      await repo.deleteSession(hashToken(token));
    },

    async requestPasswordReset(email: string): Promise<void> {
      const user = await repo.userByEmail(email);
      if (user === null) return;
      const token = randomToken();
      const createdAt = now();
      await db.transaction(async (sql) => {
        const tx = accountRepository(sql);
        await tx.deletePasswordResetsOf(user.id);
        await tx.createPasswordReset({
          tokenHash: hashToken(token),
          userId: user.id,
          createdAt,
          expiresAt: createdAt + RESET_LINK_TTL_MS,
        });
      });
      deliver('reset-password', MAILS.resetPassword(email, link('/reset-password', token)));
    },

    /** Uses a reset link: sets the password, ends every session, and signs in. Null if dead. */
    async resetPassword(token: string, password: string): Promise<NewSession | null> {
      const passwordHash = await hashPassword(password);
      return db.transaction(async (sql) => {
        const tx = accountRepository(sql);
        const userId = await tx.consumePasswordReset(hashToken(token), now());
        const user = userId === null ? null : await tx.userById(userId);
        if (user === null) return null;
        await tx.setPasswordHash(user.id, passwordHash);
        await tx.deleteSessionsOf(user.id);
        return startSession(tx, user);
      });
    },

    /** Signs in with a verified Google profile: the linked account, the same address, or a new one. */
    async signInWithGoogle(profile: GoogleProfile): Promise<NewSession> {
      return db.transaction(async (sql) => {
        const tx = accountRepository(sql);
        const linked = await tx.userByOAuth('google', profile.subject);
        if (linked !== null) return startSession(tx, linked);
        const user =
          (await tx.userByEmail(profile.email)) ??
          (await tx.createUser({
            id: createId(),
            email: profile.email,
            displayName: (profile.name ?? fallbackName(profile.email)).slice(0, 80),
            passwordHash: null,
            createdAt: now(),
          }));
        if (user === null) throw new Error('account vanished while it was being created');
        await tx.linkOAuth({
          provider: 'google',
          subject: profile.subject,
          userId: user.id,
          createdAt: now(),
        });
        await tx.deletePendingSignUpsFor(profile.email);
        return startSession(tx, user);
      });
    },

    /**
     * "Publish this local workspace": registers its id on the server with the user as owner. The
     * client then syncs it, and the CRDT merge uploads its history (ARCHITECTURE, Local data).
     */
    async publishWorkspace(userId: string, workspaceId: string): Promise<PublishResult> {
      return db.transaction(async (sql) => {
        const tx = accountRepository(sql);
        if (await tx.createWorkspace({ id: workspaceId, ownerId: userId, createdAt: now() })) {
          return { status: 'created', role: 'owner' };
        }
        const role = await tx.roleIn(workspaceId, userId);
        return role === null ? { status: 'taken' } : { status: 'member', role };
      });
    },

    /**
     * Creates a share link (D50): a 256-bit token, of which only the hash is stored, granting view or
     * edit (never owner). Only members whose role may share can make one; null otherwise.
     */
    async createShareLink(
      userId: string,
      workspaceId: string,
      input: { permission: SharePermission; expiresInDays: ShareExpiryDays | null },
    ): Promise<{ link: ShareLink; token: string } | null> {
      const role = await repo.roleIn(workspaceId, userId);
      if (role === null || !can(role, 'workspace.share')) return null;
      const token = randomToken();
      const createdAt = now();
      const link: ShareLink = {
        id: createId(),
        workspaceId,
        permission: input.permission,
        createdBy: userId,
        createdAt,
        expiresAt: input.expiresInDays === null ? null : createdAt + input.expiresInDays * DAY_MS,
        revokedAt: null,
      };
      await repo.createShareLink({ ...link, tokenHash: hashToken(token) });
      return { link, token };
    },

    /** The workspace's working links, for members who may share; null for anyone else. */
    async listShareLinks(userId: string, workspaceId: string): Promise<ShareLink[] | null> {
      const role = await repo.roleIn(workspaceId, userId);
      if (role === null || !can(role, 'workspace.share')) return null;
      return repo.liveShareLinks(workspaceId, now());
    },

    async revokeShareLink(
      userId: string,
      workspaceId: string,
      shareId: string,
    ): Promise<'revoked' | 'not-found' | 'forbidden'> {
      const role = await repo.roleIn(workspaceId, userId);
      if (role === null || !can(role, 'workspace.share')) return 'forbidden';
      return (await repo.revokeShareLink(workspaceId, shareId, now())) ? 'revoked' : 'not-found';
    },

    /** Opens a share link: its workspace and the role it grants, or null if it doesn't work. */
    async redeemShareLink(token: string): Promise<{ link: ShareLink; role: Role } | null> {
      const link = await repo.shareLinkByHash(hashToken(token));
      if (link === null || !isLive(link, now())) return null;
      return { link, role: roleForShareLink(link.permission) };
    },

    /**
     * The role a share link grants in a workspace right now, checked on every connect: null once it
     * is revoked or expired, so it stops working at the next connect (PLAN M4 acceptance).
     */
    async shareRole(shareId: string, workspaceId: string): Promise<Role | null> {
      const link = await repo.shareLinkById(shareId);
      if (link === null || link.workspaceId !== workspaceId || !isLive(link, now())) return null;
      return roleForShareLink(link.permission);
    },

    /**
     * Deletes an account (D63): the user, their sessions and sign-in links, and the workspaces they
     * own with every membership and share link in them. Returns those workspaces' ids, so the server
     * can close their connections and delete their documents; null if there is no such user.
     */
    async deleteAccount(userId: string): Promise<{ workspaceIds: string[] } | null> {
      return db.transaction(async (sql) => {
        const tx = accountRepository(sql);
        const user = await tx.userById(userId);
        if (user === null) return null;
        const workspaceIds = await tx.ownedWorkspaces(userId);
        await tx.deleteUser(user);
        return { workspaceIds };
      });
    },

    membershipsOf(userId: string): Promise<Membership[]> {
      return repo.membershipsOf(userId);
    },

    roleIn(workspaceId: string, userId: string): Promise<Role | null> {
      return repo.roleIn(workspaceId, userId);
    },

    pruneExpired(): Promise<number> {
      return repo.pruneExpired(now());
    },

    /** Resolves once every email queued so far has been handed to the mailer (tests, shutdown). */
    async idle(): Promise<void> {
      await Promise.all([...sending]);
    },
  };
}

export type AuthService = ReturnType<typeof createAuthService>;
