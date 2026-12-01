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
 * shared parser; the token must be valid and grant the document's workspace. Viewers are read-only,
 * which the server enforces by dropping their updates (ARCHITECTURE, Permissions).
 * Throws TokenError or AccessDenied; the reason codes are safe to log.
 */
export async function authorizeConnection(
  input: { token: string | null | undefined; documentName: string },
  secret: string,
  now?: Date,
): Promise<ConnectionContext> {
  const doc = parseDocName(input.documentName);
  if (doc === null) throw new AccessDenied('bad-document-name');
  const claims = await verifyConnectToken(input.token, secret, now);
  if (claims.ws !== doc.workspaceId) throw new AccessDenied('no-access');
  return {
    userId: claims.sub,
    name: claims.name,
    workspaceId: doc.workspaceId,
    role: claims.role,
    readOnly: isReadOnly(claims.role),
  };
}

export function denialReason(error: unknown): string {
  if (error instanceof TokenError || error instanceof AccessDenied) return error.reason;
  return 'error';
}
