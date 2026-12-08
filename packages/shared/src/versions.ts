/**
 * Version history (M5, D54): the rules shared by the sync server (versions of synced documents) and
 * the browser (versions of local-only documents, in IndexedDB), and the messages a client and the
 * server exchange about versions over the document's WebSocket.
 *
 * A version is a full copy of a document's encoded Yjs state (`Y.encodeStateAsUpdate`), never a
 * Yjs snapshot: snapshots need `gc: false`, which makes every live document keep its deleted
 * content forever. Copies cost storage instead, which retention bounds.
 */
import * as z from 'zod';
import { isValidId } from './doc-names.ts';

export type VersionKind = 'auto' | 'named';

/** A version as lists show it (the state itself is fetched separately). */
export interface VersionInfo {
  id: string;
  kind: VersionKind;
  /** A named version's name; null for automatic ones. */
  label: string | null;
  /** Milliseconds since the epoch. */
  createdAt: number;
}

/** A version with what deciding the next one needs. */
export interface VersionRecord extends VersionInfo {
  /** SHA-256 of the state (hex), so an unchanged document isn't saved twice. */
  stateHash: string;
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** An automatic version at most this often while people edit. */
export const AUTO_VERSION_INTERVAL_MS = 10 * MINUTE;
export const MAX_VERSION_LABEL_LENGTH = 80;
/** Named versions per document; past it, naming another is refused until one is deleted. */
export const MAX_NAMED_VERSIONS = 50;

/**
 * Whether to save an automatic version of a document whose state hashes to `stateHash`. Never for
 * an unchanged document (the same state as its newest version, of either kind). Otherwise when
 * everyone has left (`idle`), when there is no automatic version yet, or when the newest automatic
 * one is at least `AUTO_VERSION_INTERVAL_MS` old.
 */
export function needsAutoVersion(
  versions: readonly VersionRecord[],
  stateHash: string,
  now: number,
  idle: boolean,
): boolean {
  const newest = newestFirst(versions)[0];
  if (newest !== undefined && newest.stateHash === stateHash) return false;
  if (idle) return true;
  const lastAuto = newestFirst(versions).find((version) => version.kind === 'auto');
  return lastAuto === undefined || now - lastAuto.createdAt >= AUTO_VERSION_INTERVAL_MS;
}

function newestFirst<T extends VersionInfo>(versions: readonly T[]): T[] {
  return [...versions].sort((a, b) => b.createdAt - a.createdAt || (a.id < b.id ? -1 : 1));
}

/**
 * The automatic versions retention removes (ids). Named versions are kept until deleted. Of the
 * automatic ones, the newest is always kept; then the newest of each hour for the last day, and
 * the newest of each day for the last 30 days; older ones go.
 */
export function autoVersionsToPrune(versions: readonly VersionInfo[], now: number): string[] {
  const autos = newestFirst(versions.filter((version) => version.kind === 'auto'));
  const seen = new Set<string>();
  const prune: string[] = [];
  autos.forEach((version, index) => {
    const age = Math.max(0, now - version.createdAt);
    const bucket =
      age < DAY ? `h${String(Math.floor(age / HOUR))}` : `d${String(Math.floor(age / DAY))}`;
    const keep = index === 0 || (age < 30 * DAY && !seen.has(bucket));
    seen.add(bucket);
    if (!keep) prune.push(version.id);
  });
  return prune;
}

/** Trims and caps a version's name; null when nothing is left. */
export function normaliseVersionLabel(label: string): string | null {
  const trimmed = label.trim().slice(0, MAX_VERSION_LABEL_LENGTH).trim();
  return trimmed === '' ? null : trimmed;
}

// Messages over the document's WebSocket (Hocuspocus stateless messages), as JSON strings. Every
// request carries an id the answer repeats. Both sides parse what they receive: it is untrusted.

const requestId = z.string().min(1).max(64);
const versionId = z.string().refine(isValidId);

const versionRequest = z.discriminatedUnion('t', [
  z.object({ t: z.literal('versions/list'), req: requestId }),
  z.object({ t: z.literal('versions/create'), req: requestId, label: z.string().max(1000) }),
  z.object({ t: z.literal('versions/get'), req: requestId, id: versionId }),
]);
export type VersionRequest = z.infer<typeof versionRequest>;

export const VERSION_ERRORS = ['read-only', 'not-found', 'limit', 'invalid', 'failed'] as const;
export type VersionError = (typeof VERSION_ERRORS)[number];

const versionInfo = z.object({
  id: versionId,
  kind: z.enum(['auto', 'named']),
  label: z.string().max(MAX_VERSION_LABEL_LENGTH).nullable(),
  createdAt: z.number().int().nonnegative(),
});

const versionReply = z.discriminatedUnion('t', [
  z.object({ t: z.literal('versions/list'), req: requestId, versions: z.array(versionInfo) }),
  z.object({ t: z.literal('versions/created'), req: requestId, version: versionInfo }),
  /** `state` is base64; null when the version doesn't exist. */
  z.object({
    t: z.literal('versions/state'),
    req: requestId,
    id: versionId,
    state: z.string().nullable(),
  }),
  z.object({ t: z.literal('versions/error'), req: requestId, error: z.enum(VERSION_ERRORS) }),
  /** Sent to everyone on the document when its list changes. */
  z.object({ t: z.literal('versions/changed') }),
]);
export type VersionReply = z.infer<typeof versionReply>;

function parseJson(payload: string): unknown {
  try {
    return JSON.parse(payload) as unknown;
  } catch {
    return null;
  }
}

/** A client's request, or null if `payload` isn't one (other stateless messages, or junk). */
export function parseVersionRequest(payload: string): VersionRequest | null {
  const parsed = versionRequest.safeParse(parseJson(payload));
  return parsed.success ? parsed.data : null;
}

/** The server's reply, or null if `payload` isn't one. */
export function parseVersionReply(payload: string): VersionReply | null {
  const parsed = versionReply.safeParse(parseJson(payload));
  return parsed.success ? parsed.data : null;
}
