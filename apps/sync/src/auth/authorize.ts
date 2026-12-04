import { isReadOnly, parseDocName, type Role } from '@knitpad/shared';
import { TokenError, verifyConnectToken } from './connect-token.ts';

/** What the server knows about a connection once it is allowed in (Hocuspocus context). */
export interface ConnectionContext {
  userId: string;
  name: string | undefined;
  workspaceId: string;
  role: Role;
  readOnly: boolean;
  /** The share link the connection came through, or null for members and dev grants (D50). */
  shareId: string | null;
}

/** Where roles come from (D48). */
export interface AccessRules {
  /** A member's role in a workspace, from the memberships table; null if not a member. */
  roleIn(workspaceId: string, userId: string): Promise<Role | null>;
  /** The role a share link grants in a workspace now; null if revoked, expired or unknown (D50). */
  shareRole(shareId: string, workspaceId: string): Promise<Role | null>;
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
 * workspace from its memberships. A grant token works only for its own workspace: a share-link grant
 * gets the role its link grants now (revoked or expired: none); a dev grant its own role, and only
 * where `devGrants` allows it. Viewers are read-only, which the server enforces by dropping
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
  } else if (claims.ws !== doc.workspaceId) {
    role = null;
  } else if (claims.sid !== undefined) {
    // A share link: its current state in the database decides, not the token's own claim.
    role = await access.shareRole(claims.sid, claims.ws);
  } else {
    role = access.devGrants ? claims.role : null;
  }
  if (role === null) throw new AccessDenied('no-access');
  return {
    userId: claims.sub,
    name: claims.name,
    workspaceId: doc.workspaceId,
    role,
    readOnly: isReadOnly(role),
    shareId: claims.ws !== undefined && claims.sid !== undefined ? claims.sid : null,
  };
}

export function denialReason(error: unknown): string {
  if (error instanceof TokenError || error instanceof AccessDenied) return error.reason;
  return 'error';
}
