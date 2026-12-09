import { timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createId, isValidId, type SharePermission } from '@knitpad/shared';
import { jwtVerify, SignJWT } from 'jose';
import { z } from 'zod';
import { CONNECT_TOKEN_MAX_AGE_SECONDS, issueConnectToken } from '../auth/connect-token.ts';
import {
  clientAddress,
  corsHeaders,
  HttpError,
  parseCookies,
  readJson,
  sendJson,
  serializeCookie,
} from '../http.ts';
import type { Logger } from '../logger.ts';
import type { ShareLink, User } from './account-repository.ts';
import {
  publicUser,
  SHARE_EXPIRY_DAYS,
  type AuthService,
  type NewSession,
  type ShareExpiryDays,
} from './auth-service.ts';
import { GoogleSignInError, type GoogleClient } from './google.ts';
import type { RateLimiter } from './rate-limit.ts';
import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  pkceChallenge,
  purposeKey,
  randomToken,
} from './secrets.ts';

/** Inputs, validated before anything else sees them. Emails are trimmed and lower-cased. */
const Email = z.string().trim().toLowerCase().pipe(z.email().max(254));
const Password = z.string().min(PASSWORD_MIN_LENGTH).max(PASSWORD_MAX_LENGTH);
/** No control characters and no bidirectional overrides, which could disguise a name. */
const DisplayName = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .regex(/^[^\p{Cc}‪-‮⁦-⁩]*$/u);
/** A link token: 32 random bytes, base64url. */
const LinkToken = z.string().regex(/^[A-Za-z0-9_-]{43}$/);

const SignUpBody = z.object({ email: Email, password: Password, name: DisplayName });
const SignInBody = z.object({ email: Email, password: z.string().min(1).max(PASSWORD_MAX_LENGTH) });
const EmailBody = z.object({ email: Email });
const TokenBody = z.object({ token: LinkToken });
const ResetBody = z.object({ token: LinkToken, password: Password });
const PublishBody = z.object({ id: z.string().refine(isValidId) });
/** Deleting an account needs its address typed again, so a stray request can't do it (D63). */
const DeleteAccountBody = z.object({ confirmEmail: Email });
const ShareBody = z.object({
  permission: z.enum(['view', 'edit']),
  expiresInDays: z
    .number()
    .refine((days): days is ShareExpiryDays =>
      (SHARE_EXPIRY_DAYS as readonly number[]).includes(days),
    )
    .nullable(),
});

/** What the web app may see of a share link: never its token (that exists only at creation). */
function publicShareLink(link: ShareLink) {
  return {
    id: link.id,
    permission: link.permission satisfies SharePermission,
    createdAt: link.createdAt,
    expiresAt: link.expiresAt,
  };
}

const GoogleState = z.object({
  state: z.string(),
  nonce: z.string(),
  verifier: z.string(),
  next: z.string(),
});

const MINUTE = 60_000;
/** Rate limits (D48): [limit, window]. Mail limits stop the server being used to flood an inbox. */
const LIMITS = {
  signInPerAddress: [30, 15 * MINUTE],
  signInPerEmail: [10, 15 * MINUTE],
  mailPerAddress: [10, 60 * MINUTE],
  mailPerEmail: [5, 60 * MINUTE],
  linkPerAddress: [30, 15 * MINUTE],
  shareRedeemPerAddress: [60, 15 * MINUTE],
} as const;

const GOOGLE_STATE_TTL_SECONDS = 10 * 60;

/**
 * Where a sign-in may send the browser afterwards: a path in the web app, never another site
 * (`//evil.example` and `/\evil.example` are refused).
 */
export function safeNext(value: string | null | undefined): string {
  if (value === null || value === undefined || value.length > 512) return '/';
  return /^\/(?![/\\])[A-Za-z0-9\-._~!$&'()*+,;=:@%/?]*$/.test(value) ? value : '/';
}

export interface AuthRoutesOptions {
  service: AuthService;
  /** Null when Google isn't configured: its routes then 404 and the session says so. */
  google: GoogleClient | null;
  limiter: RateLimiter;
  logger: Logger;
  jwtSecret: string;
  allowedOrigins: readonly string[];
  /** The web app's origin: emails link to it, Google sign-in returns to it. */
  appUrl: string;
  /** True when this server is reached over https: cookies get Secure and the `__Host-` prefix. */
  secureCookies: boolean;
  trustProxy: boolean;
  /** Called after a share link is revoked, so the server can close the connections it opened. */
  onShareRevoked?: (workspaceId: string, shareId: string) => void;
  /**
   * Called after an account is deleted, with the workspaces it owned, so the server can close
   * their connections and delete their documents (D63). Must not throw.
   */
  onAccountDeleted?: (userId: string, workspaceIds: readonly string[]) => Promise<void>;
  now?: () => number;
}

interface Context {
  request: IncomingMessage;
  response: ServerResponse;
  url: URL;
  cors: Record<string, string>;
  address: string;
  /** Path parameters, from a route with a pattern. */
  params: string[];
}

/**
 * The account routes (M4, D48, D50): `/auth/*`, `/workspaces` (publish), `/workspaces/:id/shares`
 * and `/shares/redeem`. JSON in and out, CORS with
 * credentials for ALLOWED_ORIGINS only, and every POST must come from an allowed Origin (with a
 * JSON content type), so another site can't act with a visitor's session cookie.
 * Returns a handler that answers the request and resolves true, or resolves false if the path
 * isn't one of these.
 */
export function createAuthRoutes(options: AuthRoutesOptions) {
  const { service, google, limiter, logger, allowedOrigins, appUrl, secureCookies } = options;
  const now = options.now ?? Date.now;
  const sessionCookieName = secureCookies ? '__Host-kp_session' : 'kp_session';
  const googleCookieName = secureCookies ? '__Host-kp_google' : 'kp_google';
  const googleKey = purposeKey(options.jwtSecret, 'google-sign-in-state');

  function limit(key: string, [max, windowMs]: readonly [number, number]): void {
    const retryAfter = limiter.hit(key, max, windowMs);
    if (retryAfter > 0)
      throw new HttpError(429, 'too_many_requests', { 'retry-after': String(retryAfter) });
  }

  async function body<T>(request: IncomingMessage, schema: z.ZodType<T>): Promise<T> {
    const parsed = schema.safeParse(await readJson(request));
    if (!parsed.success) throw new HttpError(400, 'invalid_request');
    return parsed.data;
  }

  function sessionCookie(session: NewSession): string {
    return serializeCookie(sessionCookieName, session.token, {
      // Rounded: a millisecond spent since the session was made shouldn't show as 2591999.
      maxAge: Math.round((session.expiresAt - now()) / 1000),
      secure: secureCookies,
    });
  }

  const clearSession = (): string =>
    serializeCookie(sessionCookieName, '', { maxAge: 0, secure: secureCookies });
  const clearGoogle = (): string =>
    serializeCookie(googleCookieName, '', { maxAge: 0, secure: secureCookies });

  function sessionToken(request: IncomingMessage): string | null {
    const token = parseCookies(request.headers.cookie).get(sessionCookieName);
    return token !== undefined && LinkToken.safeParse(token).success ? token : null;
  }

  async function currentUser(request: IncomingMessage): Promise<User | null> {
    const token = sessionToken(request);
    return token === null ? null : service.userForSession(token);
  }

  async function requireUser(request: IncomingMessage): Promise<User> {
    const user = await currentUser(request);
    if (user === null) throw new HttpError(401, 'signed_out');
    return user;
  }

  function signedIn(context: Context, status: number, session: NewSession): void {
    sendJson(
      context.response,
      status,
      { user: session.user },
      {
        ...context.cors,
        'set-cookie': sessionCookie(session),
      },
    );
  }

  function redirect(response: ServerResponse, location: string, cookies: string[]): void {
    response.writeHead(302, { location, 'cache-control': 'no-store', 'set-cookie': cookies });
    response.end();
  }

  const routes = new Map<string, (context: Context) => Promise<void>>([
    [
      'GET /auth/session',
      async ({ request, response, cors }) => {
        const providers = { google: google !== null };
        const user = await currentUser(request);
        if (user === null) {
          // A cookie for a session that ended (signed out elsewhere, expired): drop it.
          const stale: Record<string, string> =
            sessionToken(request) !== null ? { 'set-cookie': clearSession() } : {};
          sendJson(response, 200, { user: null, workspaces: [], providers }, { ...cors, ...stale });
          return;
        }
        const memberships = await service.membershipsOf(user.id);
        sendJson(
          response,
          200,
          {
            user: publicUser(user),
            workspaces: memberships.map((m) => ({ id: m.workspaceId, role: m.role })),
            providers,
          },
          cors,
        );
      },
    ],
    [
      'POST /auth/sign-up',
      async ({ request, response, cors, address }) => {
        const input = await body(request, SignUpBody);
        limit(`mail:ip:${address}`, LIMITS.mailPerAddress);
        limit(`mail:email:${input.email}`, LIMITS.mailPerEmail);
        await service.signUp(input);
        // The same answer whether or not the address has an account.
        sendJson(response, 202, { status: 'check_email' }, cors);
      },
    ],
    [
      'POST /auth/verify-email',
      async (context) => {
        const { token } = await body(context.request, TokenBody);
        limit(`link:ip:${context.address}`, LIMITS.linkPerAddress);
        const session = await service.verifyEmail(token);
        if (session === null) throw new HttpError(400, 'invalid_link');
        signedIn(context, 200, session);
      },
    ],
    [
      'POST /auth/sign-in',
      async (context) => {
        const input = await body(context.request, SignInBody);
        limit(`sign-in:ip:${context.address}`, LIMITS.signInPerAddress);
        limit(`sign-in:email:${input.email}`, LIMITS.signInPerEmail);
        const result = await service.signIn(input);
        if (!result.ok) throw new HttpError(401, 'invalid_credentials');
        signedIn(context, 200, result.session);
      },
    ],
    [
      'POST /auth/sign-out',
      async ({ request, response, cors }) => {
        const token = sessionToken(request);
        if (token !== null) await service.signOut(token);
        response.writeHead(204, {
          ...cors,
          'cache-control': 'no-store',
          'set-cookie': clearSession(),
        });
        response.end();
      },
    ],
    [
      'POST /auth/delete-account',
      async ({ request, response, cors }) => {
        const user = await requireUser(request);
        const { confirmEmail } = await body(request, DeleteAccountBody);
        if (confirmEmail !== user.email) throw new HttpError(400, 'email_mismatch');
        const deleted = await service.deleteAccount(user.id);
        if (deleted === null) throw new HttpError(401, 'signed_out');
        logger.info(
          { userId: user.id, workspaces: deleted.workspaceIds.length },
          'account deleted',
        );
        await options.onAccountDeleted?.(user.id, deleted.workspaceIds);
        response.writeHead(204, {
          ...cors,
          'cache-control': 'no-store',
          'set-cookie': clearSession(),
        });
        response.end();
      },
    ],
    [
      'POST /auth/password-reset/request',
      async ({ request, response, cors, address }) => {
        const { email } = await body(request, EmailBody);
        limit(`mail:ip:${address}`, LIMITS.mailPerAddress);
        limit(`mail:email:${email}`, LIMITS.mailPerEmail);
        await service.requestPasswordReset(email);
        sendJson(response, 202, { status: 'check_email' }, cors);
      },
    ],
    [
      'POST /auth/password-reset/confirm',
      async (context) => {
        const { token, password } = await body(context.request, ResetBody);
        limit(`link:ip:${context.address}`, LIMITS.linkPerAddress);
        const session = await service.resetPassword(token, password);
        if (session === null) throw new HttpError(400, 'invalid_link');
        signedIn(context, 200, session);
      },
    ],
    [
      'POST /auth/token',
      async ({ request, response, cors }) => {
        const user = await requireUser(request);
        const issuedAt = now();
        const token = await issueConnectToken(
          { sub: user.id, name: user.displayName.slice(0, 80) },
          options.jwtSecret,
          { now: new Date(issuedAt) },
        );
        const expiresAt = issuedAt + CONNECT_TOKEN_MAX_AGE_SECONDS * 1000;
        sendJson(response, 200, { token, expiresAt }, cors);
      },
    ],
    [
      'POST /workspaces',
      async ({ request, response, cors }) => {
        const user = await requireUser(request);
        const { id } = await body(request, PublishBody);
        const result = await service.publishWorkspace(user.id, id);
        if (result.status === 'taken') throw new HttpError(409, 'workspace_taken');
        sendJson(
          response,
          result.status === 'created' ? 201 : 200,
          { id, role: result.role },
          cors,
        );
      },
    ],
    [
      'GET /auth/google/start',
      async ({ response, url }) => {
        if (google === null) throw new HttpError(404, 'not_found');
        const state = randomToken();
        const nonce = randomToken();
        const verifier = randomToken();
        const cookie = await new SignJWT({
          state,
          nonce,
          verifier,
          next: safeNext(url.searchParams.get('next')),
        })
          .setProtectedHeader({ alg: 'HS256' })
          .setIssuedAt(Math.floor(now() / 1000))
          .setExpirationTime(Math.floor(now() / 1000) + GOOGLE_STATE_TTL_SECONDS)
          .sign(googleKey);
        const location = google.authorizationUrl({
          state,
          nonce,
          codeChallenge: pkceChallenge(verifier),
        });
        redirect(response, location, [
          serializeCookie(googleCookieName, cookie, {
            maxAge: GOOGLE_STATE_TTL_SECONDS,
            secure: secureCookies,
          }),
        ]);
      },
    ],
    [
      'GET /auth/google/callback',
      async ({ request, response, url }) => {
        if (google === null) throw new HttpError(404, 'not_found');
        const failed = (reason: string): void => {
          logger.info({ reason }, 'google sign-in failed');
          redirect(response, new URL('/sign-in?error=google', appUrl).toString(), [clearGoogle()]);
        };
        const cookie = parseCookies(request.headers.cookie).get(googleCookieName);
        if (cookie === undefined) {
          failed('no-state-cookie');
          return;
        }
        let stored: z.infer<typeof GoogleState>;
        try {
          const { payload } = await jwtVerify(cookie, googleKey, {
            algorithms: ['HS256'],
            currentDate: new Date(now()),
          });
          stored = GoogleState.parse(payload);
        } catch {
          failed('bad-state-cookie');
          return;
        }
        const state = Buffer.from(url.searchParams.get('state') ?? '');
        const expected = Buffer.from(stored.state);
        if (state.length !== expected.length || !timingSafeEqual(state, expected)) {
          failed('state-mismatch');
          return;
        }
        const code = url.searchParams.get('code');
        if (code === null || url.searchParams.has('error')) {
          failed('no-code');
          return;
        }
        let session: NewSession;
        try {
          const profile = await google.profileFromCode({
            code,
            codeVerifier: stored.verifier,
            nonce: stored.nonce,
          });
          session = await service.signInWithGoogle(profile);
        } catch (error) {
          if (error instanceof GoogleSignInError) {
            failed(error.reason);
            return;
          }
          throw error;
        }
        redirect(response, new URL(safeNext(stored.next), appUrl).toString(), [
          sessionCookie(session),
          clearGoogle(),
        ]);
      },
    ],
  ]);

  /** Workspace id and share id from a path; anything else there is a 404. */
  function ids(params: string[]): string[] {
    if (!params.every(isValidId)) throw new HttpError(404, 'not_found');
    return params;
  }

  /** Routes with path parameters (D50). */
  const patternRoutes: {
    method: string;
    pattern: RegExp;
    handler: (context: Context) => Promise<void>;
  }[] = [
    {
      method: 'GET',
      pattern: /^\/workspaces\/([^/]+)\/shares$/,
      handler: async ({ request, response, cors, params }) => {
        const [workspaceId = ''] = ids(params);
        const user = await requireUser(request);
        const links = await service.listShareLinks(user.id, workspaceId);
        if (links === null) throw new HttpError(403, 'forbidden');
        sendJson(response, 200, { links: links.map(publicShareLink) }, cors);
      },
    },
    {
      method: 'POST',
      pattern: /^\/workspaces\/([^/]+)\/shares$/,
      handler: async ({ request, response, cors, params }) => {
        const [workspaceId = ''] = ids(params);
        const user = await requireUser(request);
        const input = await body(request, ShareBody);
        const created = await service.createShareLink(user.id, workspaceId, input);
        if (created === null) throw new HttpError(403, 'forbidden');
        const url = new URL(`/s/${created.token}`, appUrl).toString();
        sendJson(response, 201, { link: publicShareLink(created.link), url }, cors);
      },
    },
    {
      method: 'POST',
      pattern: /^\/workspaces\/([^/]+)\/shares\/([^/]+)\/revoke$/,
      handler: async ({ request, response, cors, params }) => {
        const [workspaceId = '', shareId = ''] = ids(params);
        const user = await requireUser(request);
        const result = await service.revokeShareLink(user.id, workspaceId, shareId);
        if (result === 'forbidden') throw new HttpError(403, 'forbidden');
        if (result === 'not-found') throw new HttpError(404, 'not_found');
        options.onShareRevoked?.(workspaceId, shareId);
        response.writeHead(204, { ...cors, 'cache-control': 'no-store' });
        response.end();
      },
    },
  ];

  /** Opening a share link: a 15-minute grant token for its workspace, with the link's id (D50). */
  routes.set('POST /shares/redeem', async ({ request, response, cors, address }) => {
    const { token } = await body(request, TokenBody);
    limit(`share:ip:${address}`, LIMITS.shareRedeemPerAddress);
    const redeemed = await service.redeemShareLink(token);
    if (redeemed === null) throw new HttpError(400, 'invalid_link');
    // Signed in: the token names the person; otherwise a guest of this link.
    const user = await currentUser(request);
    const issuedAt = now();
    const connectToken = await issueConnectToken(
      {
        sub: user?.id ?? `guest-${createId()}`,
        ...(user === null ? {} : { name: user.displayName.slice(0, 80) }),
        ws: redeemed.link.workspaceId,
        role: redeemed.role,
        sid: redeemed.link.id,
      },
      options.jwtSecret,
      { now: new Date(issuedAt) },
    );
    sendJson(
      response,
      200,
      {
        token: connectToken,
        expiresAt: issuedAt + CONNECT_TOKEN_MAX_AGE_SECONDS * 1000,
        workspaceId: redeemed.link.workspaceId,
        role: redeemed.role,
      },
      cors,
    );
  });

  /** The handler for a request, with its path parameters; null if no route has the path. */
  function route(
    method: string,
    path: string,
  ): { handler?: (context: Context) => Promise<void>; params: string[] } | null {
    const exact = routes.get(`${method} ${path}`);
    if (exact !== undefined) return { handler: exact, params: [] };
    let known = [...routes.keys()].some((key) => key.endsWith(` ${path}`));
    for (const candidate of patternRoutes) {
      const match = candidate.pattern.exec(path);
      if (match === null) continue;
      known = true;
      if (candidate.method === method)
        return { handler: candidate.handler, params: match.slice(1) };
    }
    return known ? { params: [] } : null;
  }

  return async (request: IncomingMessage, response: ServerResponse): Promise<boolean> => {
    const url = new URL(request.url ?? '/', 'http://localhost');
    const path = url.pathname;
    if (!path.startsWith('/auth/') && !path.startsWith('/shares/') && path !== '/workspaces') {
      if (!path.startsWith('/workspaces/')) return false;
    }
    const method = request.method ?? 'GET';
    const origin = request.headers.origin;
    const cors = corsHeaders(origin, allowedOrigins, {
      methods: 'GET, POST, OPTIONS',
      credentials: true,
    });
    if (method === 'OPTIONS') {
      response.writeHead(204, cors);
      response.end();
      return true;
    }
    const found = route(method, path);
    try {
      if (found?.handler === undefined) {
        throw found === null
          ? new HttpError(404, 'not_found')
          : new HttpError(405, 'method_not_allowed');
      }
      const handler = found.handler;
      // Browsers send Origin with every POST; requiring an allowed one stops cross-site forms
      // and scripts from using a visitor's cookie (SameSite=Lax already blocks most of them).
      if (method === 'POST' && (origin === undefined || !allowedOrigins.includes(origin))) {
        throw new HttpError(403, 'origin_not_allowed');
      }
      await handler({
        request,
        response,
        url,
        cors,
        address: clientAddress(request, options.trustProxy),
        params: found.params,
      });
    } catch (error) {
      if (error instanceof HttpError) {
        sendJson(response, error.status, { error: error.code }, { ...cors, ...error.headers });
      } else {
        logger.error({ err: error, path: url.pathname }, 'account route failed');
        sendJson(response, 500, { error: 'internal' }, cors);
      }
    }
    return true;
  };
}
