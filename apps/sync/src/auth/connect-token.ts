import { ROLES, isValidId } from '@knitpad/shared';
import { errors, jwtVerify, SignJWT } from 'jose';
import { z } from 'zod';

/**
 * Connect tokens (D14, D32, D48): short-lived HS256 JWTs a client presents when it opens a
 * document. Two shapes:
 * - an account token (`/auth/token`): `sub` and `name` only; the server looks the role up in the
 *   workspace's memberships on every connect;
 * - a grant token, which carries its own grant, one workspace (`ws`) and a `role`: from a share
 *   link (with its id, `sid`, checked against the database on every connect, D50), or from
 *   `/dev/token` (no `sid`; honoured only with DEV_AUTH).
 */
export const CONNECT_TOKEN_MAX_AGE_SECONDS = 15 * 60;
const ALGORITHM = 'HS256';
const CLOCK_TOLERANCE_SECONDS = 5;

const ClaimsSchema = z
  .object({
    sub: z.string().min(1).max(128),
    name: z.string().max(80).optional(),
    ws: z.string().refine(isValidId, 'ws must be a valid workspace id').optional(),
    role: z.enum(ROLES).optional(),
    /** The share link a grant came from (D50); checked against `share_links` on every connect. */
    sid: z.string().refine(isValidId, 'sid must be a valid id').optional(),
  })
  .refine((claims) => (claims.ws === undefined) === (claims.role === undefined), {
    message: 'ws and role come together',
  })
  .refine((claims) => claims.sid === undefined || claims.ws !== undefined, {
    message: 'sid needs ws and role',
  });

export type ConnectClaims = z.infer<typeof ClaimsSchema>;

/** Why a token was refused; logged as a fixed code, never with the token. */
export const TOKEN_FAILURES = [
  'missing',
  'expired',
  'invalid',
  'too-long-lived',
  'bad-claims',
] as const;
export type TokenFailure = (typeof TOKEN_FAILURES)[number];

export class TokenError extends Error {
  override name = 'TokenError';
  readonly reason: TokenFailure;
  constructor(reason: TokenFailure) {
    super(`connect token refused: ${reason}`);
    this.reason = reason;
  }
}

function keyFrom(secret: string): Uint8Array {
  return new TextEncoder().encode(secret);
}

/** Signs a connect token. `ttlSeconds` may not exceed the 15-minute maximum. */
export async function issueConnectToken(
  claims: ConnectClaims,
  secret: string,
  options: { ttlSeconds?: number; now?: Date } = {},
): Promise<string> {
  const ttl = options.ttlSeconds ?? CONNECT_TOKEN_MAX_AGE_SECONDS;
  if (ttl <= 0 || ttl > CONNECT_TOKEN_MAX_AGE_SECONDS) {
    throw new Error(`ttlSeconds must be between 1 and ${String(CONNECT_TOKEN_MAX_AGE_SECONDS)}`);
  }
  const issuedAt = Math.floor((options.now ?? new Date()).getTime() / 1000);
  const { sub, ...rest } = ClaimsSchema.parse(claims);
  return new SignJWT(rest)
    .setProtectedHeader({ alg: ALGORITHM, typ: 'JWT' })
    .setSubject(sub)
    .setIssuedAt(issuedAt)
    .setExpirationTime(issuedAt + ttl)
    .sign(keyFrom(secret));
}

/**
 * Verifies a connect token: HS256 only (the algorithm is pinned, so `none` and other algorithms are
 * refused), `exp`, `iat` and `sub` required, at most 15 minutes old, claims checked with zod.
 */
export async function verifyConnectToken(
  token: string | null | undefined,
  secret: string,
  now: Date = new Date(),
): Promise<ConnectClaims> {
  if (token === null || token === undefined || token === '') throw new TokenError('missing');
  let payload: unknown;
  try {
    ({ payload } = await jwtVerify(token, keyFrom(secret), {
      algorithms: [ALGORITHM],
      requiredClaims: ['exp', 'iat', 'sub'],
      maxTokenAge: CONNECT_TOKEN_MAX_AGE_SECONDS,
      clockTolerance: CLOCK_TOLERANCE_SECONDS,
      currentDate: now,
    }));
  } catch (error) {
    if (error instanceof errors.JWTExpired) {
      // jose reports a token older than maxTokenAge as expired too; tell the two apart.
      throw new TokenError(error.claim === 'iat' ? 'too-long-lived' : 'expired');
    }
    throw new TokenError('invalid');
  }
  const exp = (payload as { exp?: unknown }).exp;
  const iat = (payload as { iat?: unknown }).iat;
  if (
    typeof exp === 'number' &&
    typeof iat === 'number' &&
    exp - iat > CONNECT_TOKEN_MAX_AGE_SECONDS
  ) {
    throw new TokenError('too-long-lived');
  }
  const claims = ClaimsSchema.safeParse(payload);
  if (!claims.success) throw new TokenError('bad-claims');
  return claims.data;
}
