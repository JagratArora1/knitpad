import { isRole, type Role, type SharePermission } from '@knitpad/shared';
import { toNumber, toNumberOrNull, type SqlExecutor } from '../db/sql.ts';

/**
 * A user as the server stores it. Every user has proven their address: a password sign-up becomes
 * a user only when its email link is used, and Google accounts arrive verified. `passwordHash`
 * never leaves the server.
 */
export interface User {
  id: string;
  /** Lower-case; unique. */
  email: string;
  displayName: string;
  /** PHC string (argon2id), or null for an account that signs in only with Google. */
  passwordHash: string | null;
  createdAt: number;
}

/** A sign-up waiting for its email link (D48). Keyed by the link token's hash. */
export interface PendingSignUp {
  email: string;
  displayName: string;
  passwordHash: string;
  expiresAt: number;
}

export interface Membership {
  workspaceId: string;
  role: Role;
}

/** A share link as stored: only the token's hash, never the token (D50). */
export interface ShareLink {
  id: string;
  workspaceId: string;
  permission: SharePermission;
  createdBy: string;
  createdAt: number;
  /** When it stops working; null for never. */
  expiresAt: number | null;
  /** When it was revoked; null while it works. */
  revokedAt: number | null;
}

interface ShareLinkRow {
  id: string;
  workspace_id: string;
  permission: string;
  created_by: string;
  created_at: unknown;
  expires_at: unknown;
  revoked_at: unknown;
}

const SHARE_COLUMNS =
  'id, workspace_id, permission, created_by, created_at, expires_at, revoked_at';

function toShareLink(row: ShareLinkRow): ShareLink {
  if (row.permission !== 'view' && row.permission !== 'edit') {
    throw new Error('unknown permission in share_links');
  }
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    permission: row.permission,
    createdBy: row.created_by,
    createdAt: toNumber(row.created_at),
    expiresAt: toNumberOrNull(row.expires_at),
    revokedAt: toNumberOrNull(row.revoked_at),
  };
}

/** Whether a link works at `now`: not revoked, not expired. */
export function isLive(link: ShareLink, now: number): boolean {
  return link.revokedAt === null && (link.expiresAt === null || link.expiresAt > now);
}

interface UserRow {
  id: string;
  email: string;
  display_name: string;
  password_hash: string | null;
  created_at: unknown;
}

const USER_COLUMNS =
  'users.id, users.email, users.display_name, users.password_hash, users.created_at';

function toUser(row: UserRow): User {
  return {
    id: row.id,
    email: row.email,
    displayName: row.display_name,
    passwordHash: row.password_hash,
    createdAt: toNumber(row.created_at),
  };
}

function toRole(value: string): Role {
  if (!isRole(value)) throw new Error('unknown role in memberships');
  return value;
}

/**
 * Reads and writes the account tables (migrations.ts). Plain data in, plain data out; the rules
 * (who may do what, token lifetimes) live in auth-service.ts. Token columns hold SHA-256 hashes,
 * never tokens. Works on a database or inside a transaction.
 */
export function accountRepository(sql: SqlExecutor) {
  async function oneUser(query: string, params: (string | number)[]): Promise<User | null> {
    const rows = await sql.all<UserRow>(query, params);
    const row = rows[0];
    return row === undefined ? null : toUser(row);
  }

  return {
    /** Inserts a user; null if the email is taken. */
    async createUser(user: User): Promise<User | null> {
      const { changes } = await sql.run(
        `INSERT INTO users (id, email, display_name, password_hash, created_at)
         VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`,
        [user.id, user.email, user.displayName, user.passwordHash, user.createdAt],
      );
      return changes === 1 ? user : null;
    },

    userById(id: string): Promise<User | null> {
      return oneUser(`SELECT ${USER_COLUMNS} FROM users WHERE id = ?`, [id]);
    },

    userByEmail(email: string): Promise<User | null> {
      return oneUser(`SELECT ${USER_COLUMNS} FROM users WHERE email = ?`, [email]);
    },

    async setPasswordHash(userId: string, passwordHash: string): Promise<void> {
      await sql.run('UPDATE users SET password_hash = ? WHERE id = ?', [passwordHash, userId]);
    },

    async createSession(session: {
      tokenHash: string;
      userId: string;
      createdAt: number;
      expiresAt: number;
    }): Promise<void> {
      await sql.run(
        'INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)',
        [session.tokenHash, session.userId, session.createdAt, session.expiresAt],
      );
    },

    /** The user a live (unexpired) session belongs to. */
    sessionUser(tokenHash: string, now: number): Promise<User | null> {
      return oneUser(
        `SELECT ${USER_COLUMNS} FROM sessions JOIN users ON users.id = sessions.user_id
         WHERE sessions.token_hash = ? AND sessions.expires_at > ?`,
        [tokenHash, now],
      );
    },

    async deleteSession(tokenHash: string): Promise<void> {
      await sql.run('DELETE FROM sessions WHERE token_hash = ?', [tokenHash]);
    },

    async deleteSessionsOf(userId: string): Promise<void> {
      await sql.run('DELETE FROM sessions WHERE user_id = ?', [userId]);
    },

    async createPendingSignUp(pending: PendingSignUp & { tokenHash: string; createdAt: number }) {
      await sql.run(
        `INSERT INTO pending_signups
           (token_hash, email, display_name, password_hash, created_at, expires_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [
          pending.tokenHash,
          pending.email,
          pending.displayName,
          pending.passwordHash,
          pending.createdAt,
          pending.expiresAt,
        ],
      );
    },

    /**
     * Uses up a sign-up link: deletes it and returns it if it was live. A link works once, even when
     * two requests race (only one DELETE returns the row).
     */
    async consumePendingSignUp(tokenHash: string, now: number): Promise<PendingSignUp | null> {
      const rows = await sql.all<{
        email: string;
        display_name: string;
        password_hash: string;
        expires_at: unknown;
      }>(
        `DELETE FROM pending_signups WHERE token_hash = ?
         RETURNING email, display_name, password_hash, expires_at`,
        [tokenHash],
      );
      const row = rows[0];
      if (row === undefined || toNumber(row.expires_at) <= now) return null;
      return {
        email: row.email,
        displayName: row.display_name,
        passwordHash: row.password_hash,
        expiresAt: toNumber(row.expires_at),
      };
    },

    /** Drops every other sign-up waiting on an address once it has an account. */
    async deletePendingSignUpsFor(email: string): Promise<void> {
      await sql.run('DELETE FROM pending_signups WHERE email = ?', [email]);
    },

    async createPasswordReset(reset: {
      tokenHash: string;
      userId: string;
      createdAt: number;
      expiresAt: number;
    }): Promise<void> {
      await sql.run(
        'INSERT INTO password_resets (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)',
        [reset.tokenHash, reset.userId, reset.createdAt, reset.expiresAt],
      );
    },

    /** Uses up a reset link: returns its user if it was live. Works once, like sign-up links. */
    async consumePasswordReset(tokenHash: string, now: number): Promise<string | null> {
      const rows = await sql.all<{ user_id: string; expires_at: unknown }>(
        'DELETE FROM password_resets WHERE token_hash = ? RETURNING user_id, expires_at',
        [tokenHash],
      );
      const row = rows[0];
      return row !== undefined && toNumber(row.expires_at) > now ? row.user_id : null;
    },

    /** A new reset link replaces the older ones. */
    async deletePasswordResetsOf(userId: string): Promise<void> {
      await sql.run('DELETE FROM password_resets WHERE user_id = ?', [userId]);
    },

    userByOAuth(provider: string, subject: string): Promise<User | null> {
      return oneUser(
        `SELECT ${USER_COLUMNS} FROM oauth_accounts JOIN users ON users.id = oauth_accounts.user_id
         WHERE oauth_accounts.provider = ? AND oauth_accounts.subject = ?`,
        [provider, subject],
      );
    },

    async linkOAuth(link: {
      provider: string;
      subject: string;
      userId: string;
      createdAt: number;
    }): Promise<void> {
      await sql.run(
        `INSERT INTO oauth_accounts (provider, subject, user_id, created_at) VALUES (?, ?, ?, ?)
         ON CONFLICT DO NOTHING`,
        [link.provider, link.subject, link.userId, link.createdAt],
      );
    },

    /**
     * Creates a workspace owned by `ownerId`, with their owner membership. Returns false if the id
     * is already taken (by anyone). Call inside a transaction so both rows land together.
     */
    async createWorkspace(workspace: {
      id: string;
      ownerId: string;
      createdAt: number;
    }): Promise<boolean> {
      const { changes } = await sql.run(
        'INSERT INTO workspaces (id, owner_id, created_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING',
        [workspace.id, workspace.ownerId, workspace.createdAt],
      );
      if (changes !== 1) return false;
      await sql.run(
        'INSERT INTO memberships (workspace_id, user_id, role, created_at) VALUES (?, ?, ?, ?)',
        [workspace.id, workspace.ownerId, 'owner', workspace.createdAt],
      );
      return true;
    },

    /** Ids of the workspaces a user owns. */
    async ownedWorkspaces(userId: string): Promise<string[]> {
      const rows = await sql.all<{ id: string }>(
        'SELECT id FROM workspaces WHERE owner_id = ? ORDER BY id',
        [userId],
      );
      return rows.map((row) => row.id);
    },

    /**
     * Deletes a user and every row of theirs (D63): the workspaces they own, with every membership
     * and share link in them; then the user, whose sessions, Google links, password resets,
     * memberships elsewhere and share links go by cascade; and sign-ups waiting under their address.
     * Call inside a transaction.
     */
    async deleteUser(user: { id: string; email: string }): Promise<void> {
      await sql.run('DELETE FROM workspaces WHERE owner_id = ?', [user.id]);
      await sql.run('DELETE FROM pending_signups WHERE email = ?', [user.email]);
      await sql.run('DELETE FROM users WHERE id = ?', [user.id]);
    },

    /** The user's role in a workspace, or null if they aren't a member. */
    async roleIn(workspaceId: string, userId: string): Promise<Role | null> {
      const rows = await sql.all<{ role: string }>(
        'SELECT role FROM memberships WHERE workspace_id = ? AND user_id = ?',
        [workspaceId, userId],
      );
      const row = rows[0];
      return row === undefined ? null : toRole(row.role);
    },

    async membershipsOf(userId: string): Promise<Membership[]> {
      const rows = await sql.all<{ workspace_id: string; role: string }>(
        `SELECT workspace_id, role FROM memberships WHERE user_id = ?
         ORDER BY created_at, workspace_id`,
        [userId],
      );
      return rows.map((row) => ({ workspaceId: row.workspace_id, role: toRole(row.role) }));
    },

    async createShareLink(link: ShareLink & { tokenHash: string }): Promise<void> {
      await sql.run(
        `INSERT INTO share_links
           (id, workspace_id, token_hash, permission, created_by, created_at, expires_at, revoked_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          link.id,
          link.workspaceId,
          link.tokenHash,
          link.permission,
          link.createdBy,
          link.createdAt,
          link.expiresAt,
          link.revokedAt,
        ],
      );
    },

    async shareLinkByHash(tokenHash: string): Promise<ShareLink | null> {
      const rows = await sql.all<ShareLinkRow>(
        `SELECT ${SHARE_COLUMNS} FROM share_links WHERE token_hash = ?`,
        [tokenHash],
      );
      const row = rows[0];
      return row === undefined ? null : toShareLink(row);
    },

    async shareLinkById(id: string): Promise<ShareLink | null> {
      const rows = await sql.all<ShareLinkRow>(
        `SELECT ${SHARE_COLUMNS} FROM share_links WHERE id = ?`,
        [id],
      );
      const row = rows[0];
      return row === undefined ? null : toShareLink(row);
    },

    /** A workspace's links that still work at `now`, oldest first. */
    async liveShareLinks(workspaceId: string, now: number): Promise<ShareLink[]> {
      const rows = await sql.all<ShareLinkRow>(
        `SELECT ${SHARE_COLUMNS} FROM share_links
         WHERE workspace_id = ? AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > ?)
         ORDER BY created_at, id`,
        [workspaceId, now],
      );
      return rows.map(toShareLink);
    },

    /** Revokes a workspace's link. False if there is no such live link in that workspace. */
    async revokeShareLink(workspaceId: string, id: string, now: number): Promise<boolean> {
      const { changes } = await sql.run(
        'UPDATE share_links SET revoked_at = ? WHERE id = ? AND workspace_id = ? AND revoked_at IS NULL',
        [now, id, workspaceId],
      );
      return changes === 1;
    },

    /** Deletes expired sessions and links. Returns how many rows went. */
    async pruneExpired(now: number): Promise<number> {
      let removed = 0;
      for (const table of ['sessions', 'pending_signups', 'password_resets'] as const) {
        removed += (await sql.run(`DELETE FROM ${table} WHERE expires_at <= ?`, [now])).changes;
      }
      return removed;
    },
  };
}

export type AccountRepository = ReturnType<typeof accountRepository>;
