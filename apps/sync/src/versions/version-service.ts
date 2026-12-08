import { createHash } from 'node:crypto';
import {
  autoVersionsToPrune,
  createId,
  MAX_NAMED_VERSIONS,
  needsAutoVersion,
  normaliseVersionLabel,
  parseDocName,
  type VersionInfo,
  type VersionRecord,
  type VersionReply,
  type VersionRequest,
} from '@knitpad/shared';
import type { DocumentStore } from '../store/document-store.ts';

/**
 * Version history on the server (M5, D54). Hocuspocus hooks stay thin: they call these with the
 * document's name and current state, and send the replies.
 */
export interface VersionService {
  /**
   * After a document is stored: saves an automatic version if one is due (see `needsAutoVersion`),
   * then applies retention. `idle` when nobody is connected any more. Returns whether the list of
   * versions changed.
   */
  afterStore(name: string, state: Uint8Array, idle: boolean): Promise<boolean>;
  /** Answers a client's request. `changed` when the list of versions changed (tell everyone). */
  handle(
    request: VersionRequest,
    connection: { name: string; readOnly: boolean; state: () => Uint8Array },
  ): Promise<{ reply: VersionReply; changed: boolean }>;
}

/** Notes and boards have versions; the workspace index (the sidebar) doesn't. */
function hasVersions(name: string): boolean {
  const kind = parseDocName(name)?.kind;
  return kind === 'note' || kind === 'board';
}

function hashOf(state: Uint8Array): string {
  return createHash('sha256').update(state).digest('hex');
}

function info({ id, kind, label, createdAt }: VersionRecord): VersionInfo {
  return { id, kind, label, createdAt };
}

export function createVersionService(deps: {
  store: DocumentStore;
  now?: () => number;
}): VersionService {
  const { store } = deps;
  const now = deps.now ?? Date.now;

  async function save(
    name: string,
    state: Uint8Array,
    kind: 'auto' | 'named',
    label: string | null,
  ): Promise<VersionRecord> {
    const version: VersionRecord = {
      id: createId(),
      kind,
      label,
      createdAt: now(),
      stateHash: hashOf(state),
    };
    await store.saveVersion(name, version, state);
    return version;
  }

  return {
    async afterStore(name, state, idle) {
      if (!hasVersions(name)) return false;
      const versions = await store.listVersions(name);
      if (!needsAutoVersion(versions, hashOf(state), now(), idle)) return false;
      const saved = await save(name, state, 'auto', null);
      await store.deleteVersions(name, autoVersionsToPrune([saved, ...versions], now()));
      return true;
    },

    async handle(request, connection) {
      const { req } = request;
      const { name } = connection;
      if (!hasVersions(name)) {
        return { reply: { t: 'versions/error', req, error: 'invalid' }, changed: false };
      }
      switch (request.t) {
        case 'versions/list': {
          const versions = (await store.listVersions(name)).map(info);
          return { reply: { t: 'versions/list', req, versions }, changed: false };
        }
        case 'versions/get': {
          const state = await store.fetchVersion(name, request.id);
          const encoded = state === null ? null : Buffer.from(state).toString('base64');
          return {
            reply: { t: 'versions/state', req, id: request.id, state: encoded },
            changed: false,
          };
        }
        case 'versions/create': {
          if (connection.readOnly) {
            return { reply: { t: 'versions/error', req, error: 'read-only' }, changed: false };
          }
          const label = normaliseVersionLabel(request.label);
          if (label === null) {
            return { reply: { t: 'versions/error', req, error: 'invalid' }, changed: false };
          }
          const named = (await store.listVersions(name)).filter((v) => v.kind === 'named');
          if (named.length >= MAX_NAMED_VERSIONS) {
            return { reply: { t: 'versions/error', req, error: 'limit' }, changed: false };
          }
          const version = await save(name, connection.state(), 'named', label);
          return { reply: { t: 'versions/created', req, version: info(version) }, changed: true };
        }
      }
    },
  };
}
