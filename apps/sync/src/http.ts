import type { IncomingMessage, ServerResponse } from 'node:http';

/**
 * Small HTTP helpers for the sync server's plain routes (`/health`, `/dev/*`, `/auth/*`,
 * `/workspaces`). Hocuspocus owns the server, so there is no framework; these keep the routes
 * consistent: JSON in and out, bodies capped, CORS only for ALLOWED_ORIGINS.
 */

/** An expected bad request, answered with `status` and `{ error: code }`. */
export class HttpError extends Error {
  override name = 'HttpError';
  readonly status: number;
  readonly code: string;
  /** Extra response headers, such as Retry-After. */
  readonly headers: Record<string, string>;
  constructor(status: number, code: string, headers: Record<string, string> = {}) {
    super(`${String(status)} ${code}`);
    this.status = status;
    this.code = code;
    this.headers = headers;
  }
}

export const DEFAULT_BODY_LIMIT = 16 * 1024;

export function sendJson(
  response: ServerResponse,
  status: number,
  body: unknown,
  headers: Record<string, string | string[]> = {},
): void {
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    ...headers,
  });
  response.end(JSON.stringify(body));
}

/** Reads the whole body as text, or null when it is larger than `limit` bytes. */
export function readBody(
  request: IncomingMessage,
  limit = DEFAULT_BODY_LIMIT,
): Promise<string | null> {
  return new Promise((resolve, reject) => {
    let size = 0;
    let tooLarge = false;
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => {
      size += chunk.length;
      // Past the limit, keep reading (and discarding) so a 413 can still be sent on the socket.
      if (size > limit) tooLarge = true;
      else chunks.push(chunk);
    });
    request.on('end', () => resolve(tooLarge ? null : Buffer.concat(chunks).toString('utf8')));
    request.on('error', reject);
  });
}

/**
 * Reads a JSON body. Requires `Content-Type: application/json`, which a plain HTML form can't send,
 * so another site can't post to these routes without a CORS preflight (that it would fail).
 */
export async function readJson(
  request: IncomingMessage,
  limit = DEFAULT_BODY_LIMIT,
): Promise<unknown> {
  const type = request.headers['content-type'] ?? '';
  if (!/^application\/json\s*(;|$)/i.test(type)) throw new HttpError(415, 'json_required');
  const raw = await readBody(request, limit);
  if (raw === null) throw new HttpError(413, 'body_too_large');
  try {
    return JSON.parse(raw);
  } catch {
    throw new HttpError(400, 'invalid_json');
  }
}

/**
 * CORS headers for an allowed origin, or none (the browser then blocks the response).
 * `credentials` lets the page send and receive the session cookie.
 */
export function corsHeaders(
  origin: string | undefined,
  allowedOrigins: readonly string[],
  options: { methods?: string; credentials?: boolean } = {},
): Record<string, string> {
  if (origin === undefined || !allowedOrigins.includes(origin)) return {};
  return {
    'access-control-allow-origin': origin,
    'access-control-allow-methods': options.methods ?? 'POST, OPTIONS',
    'access-control-allow-headers': 'content-type',
    'access-control-max-age': '600',
    ...(options.credentials === true ? { 'access-control-allow-credentials': 'true' } : {}),
    vary: 'Origin',
  };
}

/** Cookies from a `Cookie` header. Malformed pairs are skipped. */
export function parseCookies(header: string | undefined): Map<string, string> {
  const cookies = new Map<string, string>();
  if (header === undefined) return cookies;
  for (const raw of header.split(';')) {
    const part = raw.trim();
    const index = part.indexOf('=');
    if (index <= 0) continue;
    const name = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    // Only the first of two same-named cookies counts (the most specific path comes first).
    if (!cookies.has(name)) cookies.set(name, value);
  }
  return cookies;
}

export interface CookieOptions {
  /** Seconds; 0 deletes the cookie. */
  maxAge: number;
  secure: boolean;
  path?: string;
}

/** An HttpOnly, SameSite=Lax cookie. Values are tokens (base64url) or JWTs, so need no escaping. */
export function serializeCookie(name: string, value: string, options: CookieOptions): string {
  if (!/^[A-Za-z0-9._~-]*$/.test(value)) throw new Error('cookie value must be URL-safe');
  return [
    `${name}=${value}`,
    `Path=${options.path ?? '/'}`,
    `Max-Age=${String(Math.max(0, Math.floor(options.maxAge)))}`,
    'HttpOnly',
    'SameSite=Lax',
    ...(options.secure ? ['Secure'] : []),
  ].join('; ');
}

/**
 * The client's address for rate limits. Behind a proxy (TRUST_PROXY=true, M8), the last
 * X-Forwarded-For entry, which the proxy itself appended; otherwise the socket's peer.
 */
export function clientAddress(request: IncomingMessage, trustProxy: boolean): string {
  if (trustProxy) {
    const header = request.headers['x-forwarded-for'];
    const list = (Array.isArray(header) ? header.join(',') : (header ?? '')).split(',');
    const last = list[list.length - 1]?.trim();
    if (last !== undefined && last !== '') return last;
  }
  return request.socket.remoteAddress ?? 'unknown';
}
