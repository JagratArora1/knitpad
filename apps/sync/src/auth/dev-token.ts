import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { ROLES, isValidId } from '@knitpad/shared';
import { z } from 'zod';
import { issueConnectToken } from './connect-token.ts';

/**
 * `POST /dev/token` (development only, D33): hands out a connect token for any workspace so the web
 * app can sync before accounts exist (M4). The server refuses to start with it in production.
 */
export const DEV_TOKEN_PATH = '/dev/token';
const MAX_BODY_BYTES = 4096;

const BodySchema = z.object({
  workspaceId: z.string().refine(isValidId, 'workspaceId must be a valid id'),
  role: z.enum(ROLES).default('owner'),
  /** A stable id for this browser; a random one is used if absent. */
  userId: z.string().min(1).max(128).optional(),
  name: z.string().max(80).optional(),
});

function readBody(request: IncomingMessage): Promise<string | null> {
  return new Promise((resolve, reject) => {
    let size = 0;
    let tooLarge = false;
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => {
      size += chunk.length;
      // Past the limit, keep reading (and discarding) so a 413 can still be sent on the socket.
      if (size > MAX_BODY_BYTES) tooLarge = true;
      else chunks.push(chunk);
    });
    request.on('end', () => resolve(tooLarge ? null : Buffer.concat(chunks).toString('utf8')));
    request.on('error', reject);
  });
}

function send(
  response: ServerResponse,
  status: number,
  body: unknown,
  cors: Record<string, string>,
) {
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    ...cors,
  });
  response.end(JSON.stringify(body));
}

/** CORS headers for an allowed origin, or none (the browser then blocks the response). */
export function corsHeaders(
  origin: string | undefined,
  allowedOrigins: readonly string[],
): Record<string, string> {
  if (origin === undefined || !allowedOrigins.includes(origin)) return {};
  return {
    'access-control-allow-origin': origin,
    'access-control-allow-methods': 'POST, OPTIONS',
    'access-control-allow-headers': 'content-type',
    'access-control-max-age': '600',
    vary: 'Origin',
  };
}

export async function handleDevToken(
  request: IncomingMessage,
  response: ServerResponse,
  options: { secret: string; allowedOrigins: readonly string[] },
): Promise<void> {
  const cors = corsHeaders(request.headers.origin, options.allowedOrigins);
  if (request.method === 'OPTIONS') {
    response.writeHead(204, cors);
    response.end();
    return;
  }
  if (request.method !== 'POST') {
    send(response, 405, { error: 'method_not_allowed' }, cors);
    return;
  }
  const raw = await readBody(request);
  if (raw === null) {
    send(response, 413, { error: 'body_too_large' }, cors);
    return;
  }
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    send(response, 400, { error: 'invalid_json' }, cors);
    return;
  }
  const body = BodySchema.safeParse(json);
  if (!body.success) {
    send(response, 400, { error: 'invalid_request' }, cors);
    return;
  }
  const { workspaceId, role, userId, name } = body.data;
  const token = await issueConnectToken(
    { sub: userId ?? `dev-${randomUUID()}`, ws: workspaceId, role, ...(name ? { name } : {}) },
    options.secret,
  );
  send(response, 200, { token }, cors);
}
