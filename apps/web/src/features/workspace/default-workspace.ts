import { createId, formatDocName, isValidId } from '@knitpad/shared';

/** Where this device remembers its default local workspace. */
export const DEFAULT_WORKSPACE_KEY = 'knitpad:default-workspace';

/**
 * Returns this device's default workspace id, creating and remembering one on the first visit.
 * If localStorage is unavailable (some private modes), a new id is used for this session only.
 */
export function ensureDefaultWorkspaceId(storage: Storage | null = safeLocalStorage()): string {
  const saved = readKey(storage);
  if (saved !== null && isValidId(saved)) return saved;
  const id = createId();
  try {
    storage?.setItem(DEFAULT_WORKSPACE_KEY, id);
  } catch {
    // Storage full or blocked: keep the id for this session.
  }
  return id;
}

/** The workspace index doc's name. A workspace's index doc uses the workspace id as its doc id. */
export function workspaceDocName(workspaceId: string): string {
  return formatDocName({ workspaceId, kind: 'workspace', docId: workspaceId });
}

export function noteDocName(workspaceId: string, noteId: string): string {
  return formatDocName({ workspaceId, kind: 'note', docId: noteId });
}

export function boardDocName(workspaceId: string, boardId: string): string {
  return formatDocName({ workspaceId, kind: 'board', docId: boardId });
}

function readKey(storage: Storage | null): string | null {
  try {
    return storage?.getItem(DEFAULT_WORKSPACE_KEY) ?? null;
  } catch {
    return null;
  }
}

function safeLocalStorage(): Storage | null {
  try {
    return globalThis.localStorage;
  } catch {
    return null;
  }
}
