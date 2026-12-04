import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type CryptoKey } from 'jose';
import { beforeAll, describe, expect, it } from 'vitest';
import { createGoogleClient, GOOGLE_ENDPOINTS, GoogleSignInError } from './google.ts';

const CLIENT_ID = 'client-123.apps.googleusercontent.com';
const REDIRECT = 'http://localhost:1234/auth/google/callback';
const NONCE = 'nonce-abc';

let privateKey: CryptoKey;
let keys: ReturnType<typeof createLocalJWKSet>;
let otherKey: CryptoKey;

beforeAll(async () => {
  const pair = await generateKeyPair('RS256');
  privateKey = pair.privateKey;
  const jwk = { ...(await exportJWK(pair.publicKey)), kid: 'k1', alg: 'RS256', use: 'sig' };
  keys = createLocalJWKSet({ keys: [jwk] });
  otherKey = (await generateKeyPair('RS256')).privateKey;
});

function idToken(
  claims: Record<string, unknown> = {},
  options: { key?: CryptoKey; issuer?: string; audience?: string } = {},
): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({
    email: 'Ada@Example.test',
    email_verified: true,
    name: ' Ada Lovelace ',
    nonce: NONCE,
    ...claims,
  })
    .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
    .setIssuer(options.issuer ?? 'https://accounts.google.com')
    .setAudience(options.audience ?? CLIENT_ID)
    .setSubject('google-sub-1')
    .setIssuedAt(now)
    .setExpirationTime(now + 300)
    .sign(options.key ?? privateKey);
}

/** A client whose token endpoint answers with `body` (status `status`), recording the request. */
function client(body: () => Promise<unknown>, status = 200) {
  const requests: { url: string; body: string }[] = [];
  const fetchImpl: typeof fetch = async (input, init) => {
    const url = input instanceof Request ? input.url : input.toString();
    requests.push({ url, body: typeof init?.body === 'string' ? init.body : '' });
    return new Response(JSON.stringify(await body()), { status });
  };
  const google = createGoogleClient({
    clientId: CLIENT_ID,
    clientSecret: 'shh',
    redirectUri: REDIRECT,
    fetchImpl,
    keys,
  });
  return { google, requests };
}

async function failure(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof GoogleSignInError) return error.reason;
    throw error;
  }
  return 'succeeded';
}

const exchange = { code: 'auth-code', codeVerifier: 'verifier-xyz', nonce: NONCE };

describe('Google sign-in client', () => {
  it('builds an authorization URL with PKCE, state and nonce', () => {
    const { google } = client(() => Promise.resolve({}));
    const url = new URL(google.authorizationUrl({ state: 's1', nonce: 'n1', codeChallenge: 'c1' }));
    expect(`${url.origin}${url.pathname}`).toBe(GOOGLE_ENDPOINTS.authorize);
    expect(Object.fromEntries(url.searchParams)).toEqual({
      client_id: CLIENT_ID,
      redirect_uri: REDIRECT,
      response_type: 'code',
      scope: 'openid email profile',
      state: 's1',
      nonce: 'n1',
      code_challenge: 'c1',
      code_challenge_method: 'S256',
      prompt: 'select_account',
    });
  });

  it('exchanges the code with the verifier and returns the verified profile', async () => {
    const { google, requests } = client(async () => ({ id_token: await idToken() }));
    expect(await google.profileFromCode(exchange)).toEqual({
      subject: 'google-sub-1',
      email: 'ada@example.test',
      name: 'Ada Lovelace',
    });
    expect(requests).toHaveLength(1);
    expect(requests[0]?.url).toBe(GOOGLE_ENDPOINTS.token);
    expect(Object.fromEntries(new URLSearchParams(requests[0]?.body))).toEqual({
      grant_type: 'authorization_code',
      code: 'auth-code',
      code_verifier: 'verifier-xyz',
      client_id: CLIENT_ID,
      client_secret: 'shh',
      redirect_uri: REDIRECT,
    });
  });

  it('refuses an ID token with the wrong nonce, audience, issuer or signature', async () => {
    const cases: (() => Promise<string>)[] = [
      () => idToken({ nonce: 'replayed' }),
      () => idToken({}, { audience: 'someone-else' }),
      () => idToken({}, { issuer: 'https://evil.example' }),
      () => idToken({}, { key: otherKey }),
      () => Promise.resolve('not.a.jwt'),
    ];
    const reasons: string[] = [];
    for (const token of cases) {
      const { google } = client(async () => ({ id_token: await token() }));
      reasons.push(await failure(google.profileFromCode(exchange)));
    }
    expect(reasons).toEqual(cases.map(() => 'id-token'));
  });

  it('refuses an address Google has not verified', async () => {
    const { google } = client(async () => ({ id_token: await idToken({ email_verified: false }) }));
    expect(await failure(google.profileFromCode(exchange))).toBe('email-not-verified');
  });

  it('reports a refused or malformed token response', async () => {
    const refused = client(() => Promise.resolve({ error: 'invalid_grant' }), 400);
    expect(await failure(refused.google.profileFromCode(exchange))).toBe('token-exchange');
    const malformed = client(() => Promise.resolve({ access_token: 'x' }));
    expect(await failure(malformed.google.profileFromCode(exchange))).toBe('token-exchange');
  });
});
