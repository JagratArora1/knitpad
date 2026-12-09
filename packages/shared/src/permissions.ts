/**
 * Permission model shared by client (to hide controls) and server (to enforce).
 * The server is the only place a check is trusted; the client copy is for UX.
 *
 * M0 defines the roles and the action table. M4 adds membership storage,
 * share-link redemption and enforcement in the sync server.
 */

export const ROLES = ['owner', 'editor', 'viewer'] as const;
export type Role = (typeof ROLES)[number];

export const ACTIONS = [
  'doc.read',
  'doc.write',
  'history.restore',
  'workspace.share',
  'workspace.manageMembers',
  'workspace.delete',
] as const;
export type Action = (typeof ACTIONS)[number];

/** What a share link grants. A link never grants ownership. */
export type SharePermission = 'view' | 'edit';

const GRANTS: Record<Role, ReadonlySet<Action>> = {
  owner: new Set(ACTIONS),
  editor: new Set<Action>(['doc.read', 'doc.write', 'history.restore', 'workspace.share']),
  viewer: new Set<Action>(['doc.read']),
};

export function isRole(value: string): value is Role {
  return (ROLES as readonly string[]).includes(value);
}

export function can(role: Role, action: Action): boolean {
  return GRANTS[role].has(action);
}

/** A connection with this role must be opened read-only on the sync server. */
export function isReadOnly(role: Role): boolean {
  return !can(role, 'doc.write');
}

export function roleForShareLink(permission: SharePermission): Role {
  return permission === 'edit' ? 'editor' : 'viewer';
}

/**
 * The reason the sync server gives when it closes a document connection because the share link it
 * came through was revoked (D50). The client then stops syncing that workspace.
 */
export const SHARE_REVOKED_REASON = 'share link revoked';

/**
 * The reason the sync server gives when it closes document connections because the workspace, or
 * the account that owned it, was deleted (D63). The client treats it like a revoked share link.
 */
export const ACCESS_ENDED_REASON = 'access ended';
