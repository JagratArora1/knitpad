/**
 * Document naming scheme shared by the web client and the sync server.
 *
 * Every Yjs document that can be synced has a name of the form
 *
 *   ws/<workspaceId>/<kind>/<docId>
 *
 * The sync server parses this name on connect to decide which workspace the
 * document belongs to (for permission checks) and where to persist it. The
 * client builds the same string when it opens a provider. Keeping both sides on
 * one parser means a malformed or hostile name is rejected in one place.
 */

/** The kinds of synced documents. Each kind has its own Yjs layout (see schema.ts). */
export const DOC_KINDS = ['note', 'board', 'workspace'] as const;
export type DocKind = (typeof DOC_KINDS)[number];

/**
 * IDs are URL-safe and bounded so they are safe to use in file names, SQL keys
 * and URLs without escaping. 8 to 64 characters of [A-Za-z0-9_-].
 */
const ID_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;

export interface DocName {
  workspaceId: string;
  kind: DocKind;
  docId: string;
}

export function isValidId(id: string): boolean {
  return ID_PATTERN.test(id);
}

function isDocKind(value: string): value is DocKind {
  return (DOC_KINDS as readonly string[]).includes(value);
}

/** Builds a document name. Throws if any part is invalid, because that is a programming error. */
export function formatDocName(name: DocName): string {
  if (!isValidId(name.workspaceId)) {
    throw new Error(`invalid workspace id: ${JSON.stringify(name.workspaceId)}`);
  }
  if (!isValidId(name.docId)) {
    throw new Error(`invalid doc id: ${JSON.stringify(name.docId)}`);
  }
  return `ws/${name.workspaceId}/${name.kind}/${name.docId}`;
}

/**
 * Parses a document name received from the network. Returns null instead of
 * throwing, because the input is untrusted and a bad name is an expected case.
 */
export function parseDocName(raw: string): DocName | null {
  const parts = raw.split('/');
  if (parts.length !== 4) return null;
  const [prefix, workspaceId, kind, docId] = parts;
  if (prefix !== 'ws' || workspaceId === undefined || kind === undefined || docId === undefined) {
    return null;
  }
  if (!isValidId(workspaceId) || !isValidId(docId) || !isDocKind(kind)) return null;
  return { workspaceId, kind, docId };
}

/**
 * The start every document name of a workspace shares (`ws/<workspaceId>/`), for finding or
 * deleting all of them. Throws on an invalid id, like `formatDocName`.
 */
export function workspaceDocPrefix(workspaceId: string): string {
  if (!isValidId(workspaceId)) {
    throw new Error(`invalid workspace id: ${JSON.stringify(workspaceId)}`);
  }
  return `ws/${workspaceId}/`;
}
