import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';
import { z } from 'zod';

/**
 * "Continue with Google" (D29, D48): the OpenID Connect authorization code flow with PKCE (S256),
 * a `state` bound to the browser by a cookie, and a `nonce` checked in the ID token. The ID token
 * comes straight from Google's token endpoint over TLS and is still verified with jose against
 * Google's published keys: issuer, audience (our client id), expiry and algorithm.
 */
export const GOOGLE_ENDPOINTS = {
  authorize: 'https://accounts.google.com/o/oauth2/v2/auth',
  token: 'https://oauth2.googleapis.com/token',
  keys: 'https://www.googleapis.com/oauth2/v3/certs',
  issuers: ['https://accounts.google.com', 'accounts.google.com'],
} as const;

/** What a successful Google sign-in proves. */
export interface GoogleProfile {
  /** Google's stable user id (`sub`). */
  subject: string;
  /** Lower-cased; Google says it is verified. */
  email: string;
  name: string | null;
}

export const GOOGLE_FAILURES = ['token-exchange', 'id-token', 'email-not-verified'] as const;
export type GoogleFailure = (typeof GOOGLE_FAILURES)[number];

export class GoogleSignInError extends Error {
  override name = 'GoogleSignInError';
  readonly reason: GoogleFailure;
  constructor(reason: GoogleFailure) {
    super(`Google sign-in failed: ${reason}`);
    this.reason = reason;
  }
}

export interface GoogleClient {
  authorizationUrl(input: { state: string; nonce: string; codeChallenge: string }): string;
  /** Exchanges an authorization code for the signed-in person's verified profile. */
  profileFromCode(input: {
    code: string;
    codeVerifier: string;
    nonce: string;
  }): Promise<GoogleProfile>;
}

const TokenResponse = z.object({ id_token: z.string().min(1) });

const IdTokenClaims = z.object({
  sub: z.string().min(1).max(255),
  email: z.email().max(254),
  email_verified: z.boolean(),
  name: z.string().max(200).optional(),
  nonce: z.string().min(1),
});

const TIMEOUT_MS = 10_000;

export function createGoogleClient(options: {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  fetchImpl?: typeof fetch;
  /** Google's signing keys (tests pass local ones). */
  keys?: JWTVerifyGetKey;
}): GoogleClient {
  const fetchImpl = options.fetchImpl ?? fetch;
  const keys = options.keys ?? createRemoteJWKSet(new URL(GOOGLE_ENDPOINTS.keys));

  return {
    authorizationUrl({ state, nonce, codeChallenge }) {
      const url = new URL(GOOGLE_ENDPOINTS.authorize);
      url.search = new URLSearchParams({
        client_id: options.clientId,
        redirect_uri: options.redirectUri,
        response_type: 'code',
        scope: 'openid email profile',
        state,
        nonce,
        code_challenge: codeChallenge,
        code_challenge_method: 'S256',
        prompt: 'select_account',
      }).toString();
      return url.toString();
    },

    async profileFromCode({ code, codeVerifier, nonce }) {
      let idToken: string;
      try {
        const response = await fetchImpl(GOOGLE_ENDPOINTS.token, {
          method: 'POST',
          headers: { 'content-type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({
            grant_type: 'authorization_code',
            code,
            code_verifier: codeVerifier,
            client_id: options.clientId,
            client_secret: options.clientSecret,
            redirect_uri: options.redirectUri,
          }).toString(),
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
        if (!response.ok) throw new GoogleSignInError('token-exchange');
        idToken = TokenResponse.parse(await response.json()).id_token;
      } catch (error) {
        if (error instanceof GoogleSignInError) throw error;
        throw new GoogleSignInError('token-exchange');
      }

      let claims: z.infer<typeof IdTokenClaims>;
      try {
        const { payload } = await jwtVerify(idToken, keys, {
          issuer: [...GOOGLE_ENDPOINTS.issuers],
          audience: options.clientId,
          algorithms: ['RS256'],
          requiredClaims: ['exp', 'iat', 'sub'],
        });
        claims = IdTokenClaims.parse(payload);
      } catch {
        throw new GoogleSignInError('id-token');
      }
      if (claims.nonce !== nonce) throw new GoogleSignInError('id-token');
      if (!claims.email_verified) throw new GoogleSignInError('email-not-verified');
      const name = claims.name?.trim() ?? '';
      return {
        subject: claims.sub,
        email: claims.email.toLowerCase(),
        name: name === '' ? null : name,
      };
    },
  };
}
