import { describe, expect, it } from 'vitest';
import { ACTIONS, ROLES, can, isReadOnly, isRole, roleForShareLink } from './permissions.ts';

describe('permissions', () => {
  it('gives owners every action', () => {
    for (const action of ACTIONS) expect(can('owner', action)).toBe(true);
  });

  it('lets viewers read and nothing else', () => {
    const allowed = ACTIONS.filter((action) => can('viewer', action));
    expect(allowed).toEqual(['doc.read']);
    expect(isReadOnly('viewer')).toBe(true);
  });

  it('lets editors write but not manage members or delete the workspace', () => {
    expect(can('editor', 'doc.write')).toBe(true);
    expect(can('editor', 'workspace.manageMembers')).toBe(false);
    expect(can('editor', 'workspace.delete')).toBe(false);
    expect(isReadOnly('editor')).toBe(false);
  });

  it('keeps roles ordered by privilege: each role can do everything the next one can', () => {
    for (let i = 0; i < ROLES.length - 1; i++) {
      const higher = ROLES[i];
      const lower = ROLES[i + 1];
      if (higher === undefined || lower === undefined) throw new Error('unreachable');
      for (const action of ACTIONS) {
        if (can(lower, action)) expect(can(higher, action)).toBe(true);
      }
    }
  });

  it('maps share links to non-owner roles', () => {
    expect(roleForShareLink('view')).toBe('viewer');
    expect(roleForShareLink('edit')).toBe('editor');
  });

  it('validates untrusted role strings', () => {
    expect(isRole('editor')).toBe(true);
    expect(isRole('admin')).toBe(false);
  });
});
