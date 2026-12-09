import { describe, expect, it } from 'vitest';
import { formatDocName, parseDocName, workspaceDocPrefix } from './doc-names.ts';

describe('document names', () => {
  it('round-trips a valid name', () => {
    const name = { workspaceId: 'ws_8f3kq2Lm', kind: 'note', docId: 'doc-1a2b3c4d' } as const;
    const raw = formatDocName(name);
    expect(raw).toBe('ws/ws_8f3kq2Lm/note/doc-1a2b3c4d');
    expect(parseDocName(raw)).toEqual(name);
  });

  it.each([
    ['empty string', ''],
    ['wrong prefix', 'xx/ws_8f3kq2Lm/note/doc-1a2b3c4d'],
    ['unknown kind', 'ws/ws_8f3kq2Lm/sheet/doc-1a2b3c4d'],
    ['path traversal', 'ws/../note/doc-1a2b3c4d'],
    ['extra segment', 'ws/ws_8f3kq2Lm/note/doc-1a2b3c4d/x'],
    ['id too short', 'ws/abc/note/doc-1a2b3c4d'],
    ['id with a dot', 'ws/ws.8f3kq2Lm/note/doc-1a2b3c4d'],
    ['id too long', `ws/${'a'.repeat(65)}/note/doc-1a2b3c4d`],
  ])('rejects %s', (_label, raw) => {
    expect(parseDocName(raw)).toBeNull();
  });

  it('refuses to format an invalid id', () => {
    expect(() =>
      formatDocName({ workspaceId: '../etc', kind: 'board', docId: 'doc-1a2b3c4d' }),
    ).toThrow(/invalid workspace id/);
  });
});

describe('workspaceDocPrefix', () => {
  it('is the start of every document name in the workspace, and of no other', () => {
    const prefix = workspaceDocPrefix('workspace-01');
    expect(prefix).toBe('ws/workspace-01/');
    expect(
      formatDocName({ workspaceId: 'workspace-01', kind: 'note', docId: 'note-0001' }),
    ).toMatch(new RegExp(`^${prefix}`));
    expect(
      formatDocName({ workspaceId: 'workspace-010', kind: 'note', docId: 'note-0001' }).startsWith(
        prefix,
      ),
    ).toBe(false);
  });

  it('throws on an invalid id', () => {
    expect(() => workspaceDocPrefix('bad/id')).toThrow(/invalid workspace id/);
    expect(() => workspaceDocPrefix('')).toThrow(/invalid workspace id/);
  });
});
