import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { ROLES, isValidId } from '@knitpad/shared';
import { z } from 'zod';
import { corsHeaders, readBody, sendJson } from '../http.ts';
import { issueConnectToken } from './connect-token.ts';

/**
 * `POST /dev/token` (development only, D33): hands out a grant token for any workspace. Since M4 the
 * web app uses accounts; this stays for tests that exercise sync rather than sign-in (D48). The
 * server honours these tokens only with DEV_AUTH, and refuses to start with it in production.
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
    sendJson(response, 405, { error: 'method_not_allowed' }, cors);
    return;
  }
  const raw = await readBody(request, MAX_BODY_BYTES);
  if (raw === null) {
    sendJson(response, 413, { error: 'body_too_large' }, cors);
    return;
  }
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    sendJson(response, 400, { error: 'invalid_json' }, cors);
    return;
  }
  const body = BodySchema.safeParse(json);
  if (!body.success) {
    sendJson(response, 400, { error: 'invalid_request' }, cors);
    return;
  }
  const { workspaceId, role, userId, name } = body.data;
  const token = await issueConnectToken(
    { sub: userId ?? `dev-${randomUUID()}`, ws: workspaceId, role, ...(name ? { name } : {}) },
    options.secret,
  );
  sendJson(response, 200, { token }, cors);
}
