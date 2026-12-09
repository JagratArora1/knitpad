import { isRole, isValidId, type Role, type SharePermission } from '@knitpad/shared';

/** The signed-in person, as the sync server describes them (M4). */
export interface AccountUser {
  id: string;
  email: string;
  name: string;
}

export interface WorkspaceMembership {
  id: string;
  role: Role;
}

/** A share link as the owner sees it (its token is shown once, at creation, D50). */
export interface ShareLinkInfo {
  id: string;
  permission: SharePermission;
  createdAt: number;
  expiresAt: number | null;
}

/** What opening a share link gives: a connect token for its workspace, and the role. */
export interface ShareGrantToken {
  token: string;
  expiresAt: number;
  workspaceId: string;
  role: Role;
}

export interface SessionInfo {
  user: AccountUser | null;
  workspaces: WorkspaceMembership[];
  providers: { google: boolean };
}

/**
 * A refused request. `code` is the server's error code (`invalid_credentials`, `invalid_link`,
 * `too_many_requests`, …), `network` when the server couldn't be reached, or `bad_response`.
 */
export class AccountApiError extends Error {
  override name = 'AccountApiError';
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string) {
    super(`account request failed: ${code} (${String(status)})`);
    this.status = status;
    this.code = code;
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function parseUser(value: unknown): AccountUser | null {
  if (!isObject(value)) return null;
  const { id, email, name } = value;
  if (typeof id !== 'string' || typeof email !== 'string' || typeof name !== 'string') return null;
  return { id, email, name: name.slice(0, 80) };
}

function parseMembership(value: unknown): WorkspaceMembership | null {
  if (!isObject(value)) return null;
  const { id, role } = value;
  if (typeof id !== 'string' || !isValidId(id) || typeof role !== 'string' || !isRole(role)) {
    return null;
  }
  return { id, role };
}

function parseShareLink(value: unknown): ShareLinkInfo | null {
  if (!isObject(value)) return null;
  const { id, permission, createdAt, expiresAt } = value;
  if (typeof id !== 'string' || (permission !== 'view' && permission !== 'edit')) return null;
  if (typeof createdAt !== 'number') return null;
  if (expiresAt !== null && typeof expiresAt !== 'number') return null;
  return { id, permission, createdAt, expiresAt };
}

export function parseSession(value: unknown): SessionInfo {
  if (!isObject(value)) throw new AccountApiError(200, 'bad_response');
  const workspaces = Array.isArray(value['workspaces']) ? value['workspaces'] : [];
  const providers = isObject(value['providers']) ? value['providers'] : {};
  return {
    user: parseUser(value['user']),
    workspaces: workspaces.map(parseMembership).filter((m) => m !== null),
    providers: { google: providers['google'] === true },
  };
}

/**
 * The sync server's account routes (`/auth/*`, `/workspaces`; ARCHITECTURE, Protocols). Requests
 * carry the HttpOnly session cookie (`credentials: 'include'`); the page never sees it.
 */
export function createAccountApi(
  baseUrl: string,
  fetchImpl: typeof fetch = fetch.bind(globalThis),
) {
  async function request(method: 'GET' | 'POST', path: string, body?: unknown): Promise<unknown> {
    let response: Response;
    try {
      response = await fetchImpl(`${baseUrl}${path}`, {
        method,
        credentials: 'include',
        ...(method === 'POST'
          ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body ?? {}) }
          : {}),
      });
    } catch {
      throw new AccountApiError(0, 'network');
    }
    if (response.status === 204) return null;
    let json: unknown = null;
    try {
      json = await response.json();
    } catch {
      // Not JSON (a proxy's error page): reported by status below.
    }
    if (!response.ok) {
      const code = isObject(json) && typeof json['error'] === 'string' ? json['error'] : 'error';
      throw new AccountApiError(response.status, code);
    }
    return json;
  }

  async function signedIn(path: string, body: unknown): Promise<AccountUser> {
    const json = await request('POST', path, body);
    const user = isObject(json) ? parseUser(json['user']) : null;
    if (user === null) throw new AccountApiError(200, 'bad_response');
    return user;
  }

  return {
    session: async (): Promise<SessionInfo> => parseSession(await request('GET', '/auth/session')),
    signUp: async (input: { email: string; password: string; name: string }): Promise<void> => {
      await request('POST', '/auth/sign-up', input);
    },
    verifyEmail: (token: string) => signedIn('/auth/verify-email', { token }),
    signIn: (input: { email: string; password: string }) => signedIn('/auth/sign-in', input),
    signOut: async (): Promise<void> => {
      await request('POST', '/auth/sign-out');
    },
    /** Deletes the signed-in account (D63); the server checks `confirmEmail` is its address. */
    deleteAccount: async (confirmEmail: string): Promise<void> => {
      await request('POST', '/auth/delete-account', { confirmEmail });
    },
    requestPasswordReset: async (email: string): Promise<void> => {
      await request('POST', '/auth/password-reset/request', { email });
    },
    resetPassword: (token: string, password: string) =>
      signedIn('/auth/password-reset/confirm', { token, password }),
    connectToken: async (): Promise<{ token: string; expiresAt: number }> => {
      const json = await request('POST', '/auth/token');
      if (
        !isObject(json) ||
        typeof json['token'] !== 'string' ||
        typeof json['expiresAt'] !== 'number'
      ) {
        throw new AccountApiError(200, 'bad_response');
      }
      return { token: json['token'], expiresAt: json['expiresAt'] };
    },
    publishWorkspace: async (id: string): Promise<WorkspaceMembership> => {
      const membership = parseMembership(await request('POST', '/workspaces', { id }));
      if (membership === null) throw new AccountApiError(200, 'bad_response');
      return membership;
    },
    createShareLink: async (
      workspaceId: string,
      input: { permission: SharePermission; expiresInDays: 1 | 7 | 30 | null },
    ): Promise<{ link: ShareLinkInfo; url: string }> => {
      const json = await request('POST', `/workspaces/${workspaceId}/shares`, input);
      const link = isObject(json) ? parseShareLink(json['link']) : null;
      if (link === null || !isObject(json) || typeof json['url'] !== 'string') {
        throw new AccountApiError(200, 'bad_response');
      }
      return { link, url: json['url'] };
    },
    listShareLinks: async (workspaceId: string): Promise<ShareLinkInfo[]> => {
      const json = await request('GET', `/workspaces/${workspaceId}/shares`);
      const links = isObject(json) && Array.isArray(json['links']) ? json['links'] : [];
      return links.map(parseShareLink).filter((link) => link !== null);
    },
    revokeShareLink: async (workspaceId: string, shareId: string): Promise<void> => {
      await request('POST', `/workspaces/${workspaceId}/shares/${shareId}/revoke`);
    },
    redeemShareLink: async (token: string): Promise<ShareGrantToken> => {
      const json = await request('POST', '/shares/redeem', { token });
      if (
        !isObject(json) ||
        typeof json['token'] !== 'string' ||
        typeof json['expiresAt'] !== 'number' ||
        typeof json['workspaceId'] !== 'string' ||
        !isValidId(json['workspaceId']) ||
        typeof json['role'] !== 'string' ||
        !isRole(json['role'])
      ) {
        throw new AccountApiError(200, 'bad_response');
      }
      return {
        token: json['token'],
        expiresAt: json['expiresAt'],
        workspaceId: json['workspaceId'],
        role: json['role'],
      };
    },
    /** Where the browser goes to start "Continue with Google"; it comes back to `next`. */
    googleStartUrl: (next: string): string =>
      `${baseUrl}/auth/google/start?${new URLSearchParams({ next }).toString()}`,
  };
}

export type AccountApi = ReturnType<typeof createAccountApi>;
