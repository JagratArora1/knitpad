import { isReadOnly, parseDocName, type Role } from '@knitpad/shared';
import { TokenError, verifyConnectToken } from './connect-token.ts';

/** What the server knows about a connection once it is allowed in (Hocuspocus context). */
export interface ConnectionContext {
  userId: string;
  name: string | undefined;
  workspaceId: string;
  role: Role;
  readOnly: boolean;
}

/** Where roles come from (D48). */
export interface AccessRules {
  /** A member's role in a workspace, from the memberships table; null if not a member. */
  roleIn(workspaceId: string, userId: string): Promise<Role | null>;
  /**
   * Whether grant tokens from `/dev/token` (which name their own workspace and role) are honoured.
   * Only with DEV_AUTH, which production refuses (D33).
   */
  devGrants: boolean;
}

export const DENIALS = ['bad-document-name', 'no-access'] as const;
export type Denial = (typeof DENIALS)[number];

export class AccessDenied extends Error {
  override name = 'AccessDenied';
  readonly reason: Denial;
  constructor(reason: Denial) {
    super(`access denied: ${reason}`);
    this.reason = reason;
  }
}

/**
 * Decides whether a connection may open `documentName`. The name is untrusted input, parsed with the
 * shared parser; the token must be valid. An account token gets the user's role in the document's
 * workspace from its memberships; a grant token gets its own role, for its own workspace only, and
 * only where `devGrants` allows it. Viewers are read-only, which the server enforces by dropping
 * their updates (ARCHITECTURE, Permissions).
 * Throws TokenError or AccessDenied; the reason codes are safe to log.
 */
export async function authorizeConnection(
  input: { token: string | null | undefined; documentName: string },
  secret: string,
  access: AccessRules,
  now?: Date,
): Promise<ConnectionContext> {
  const doc = parseDocName(input.documentName);
  if (doc === null) throw new AccessDenied('bad-document-name');
  const claims = await verifyConnectToken(input.token, secret, now);
  let role: Role | null;
  if (claims.ws === undefined || claims.role === undefined) {
    role = await access.roleIn(doc.workspaceId, claims.sub);
  } else {
    role = access.devGrants && claims.ws === doc.workspaceId ? claims.role : null;
  }
  if (role === null) throw new AccessDenied('no-access');
  return {
    userId: claims.sub,
    name: claims.name,
    workspaceId: doc.workspaceId,
    role,
    readOnly: isReadOnly(role),
  };
}

export function denialReason(error: unknown): string {
  if (error instanceof TokenError || error instanceof AccessDenied) return error.reason;
  return 'error';
}
