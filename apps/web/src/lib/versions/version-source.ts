import {
  createId,
  parseVersionReply,
  type VersionError,
  type VersionInfo,
  type VersionReply,
  type VersionRequest,
} from '@knitpad/shared';
import type { MessageChannel } from '../sync/sync-client.ts';

/**
 * A document's version history (M5, D54), the same for a synced document (kept on the server) and
 * a local-only one (kept in this browser's IndexedDB).
 */
export interface VersionSource {
  /** Versions, newest first. */
  list(): Promise<VersionInfo[]>;
  /** Saves the document as it is now under `label`. */
  create(label: string): Promise<VersionInfo>;
  /** A version's encoded Yjs state, or null if there is no such version. */
  get(id: string): Promise<Uint8Array | null>;
  /** Called when the list may have changed (a version saved here or elsewhere). */
  subscribe(listener: () => void): () => void;
}

/** Why a version request failed: the server's reason, or `offline` when nothing was sent. */
export class VersionRequestError extends Error {
  override name = 'VersionRequestError';
  readonly code: VersionError | 'offline' | 'timeout';
  constructor(code: VersionError | 'offline' | 'timeout') {
    super(`version request failed: ${code}`);
    this.code = code;
  }
}

export function fromBase64(text: string): Uint8Array {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

const REPLY_TIMEOUT_MS = 15_000;

type RequestWithoutId =
  | { t: 'versions/list' }
  | { t: 'versions/create'; label: string }
  | { t: 'versions/get'; id: string };

/** Versions of a synced document, asked of the server over the document's own connection. */
export function serverVersionSource(
  messages: MessageChannel,
  name: string,
  timeoutMs = REPLY_TIMEOUT_MS,
): VersionSource {
  function ask(request: RequestWithoutId): Promise<VersionReply> {
    const req = createId();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        stop();
        reject(new VersionRequestError('timeout'));
      }, timeoutMs);
      const stop = messages.subscribe(name, (payload) => {
        const reply = parseVersionReply(payload);
        if (reply === null || !('req' in reply) || reply.req !== req) return;
        clearTimeout(timer);
        stop();
        if (reply.t === 'versions/error') reject(new VersionRequestError(reply.error));
        else resolve(reply);
      });
      const message: VersionRequest = { ...request, req };
      const sent = messages.send(name, JSON.stringify(message));
      if (!sent) {
        clearTimeout(timer);
        stop();
        reject(new VersionRequestError('offline'));
      }
    });
  }

  return {
    async list() {
      const reply = await ask({ t: 'versions/list' });
      if (reply.t !== 'versions/list') throw new VersionRequestError('failed');
      return reply.versions;
    },
    async create(label) {
      const reply = await ask({ t: 'versions/create', label });
      if (reply.t !== 'versions/created') throw new VersionRequestError('failed');
      return reply.version;
    },
    async get(id) {
      const reply = await ask({ t: 'versions/get', id });
      if (reply.t !== 'versions/state') throw new VersionRequestError('failed');
      return reply.state === null ? null : fromBase64(reply.state);
    },
    subscribe(listener) {
      return messages.subscribe(name, (payload) => {
        if (parseVersionReply(payload)?.t === 'versions/changed') listener();
      });
    },
  };
}
