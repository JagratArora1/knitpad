import type { IncomingMessage } from 'node:http';
import { describe, expect, it } from 'vitest';
import { safeNext } from './accounts/auth-routes.ts';
import { createRateLimiter } from './accounts/rate-limit.ts';
import { clientAddress, corsHeaders, parseCookies, serializeCookie } from './http.ts';

describe('cookies', () => {
  it('parses a Cookie header, keeping the first of two same-named cookies', () => {
    const cookies = parseCookies('a=1; kp_session=abc ; junk; =x; a=2');
    expect(cookies.get('a')).toBe('1');
    expect(cookies.get('kp_session')).toBe('abc');
    expect(cookies.size).toBe(2);
    expect(parseCookies(undefined).size).toBe(0);
  });

  it('writes HttpOnly, SameSite=Lax cookies, Secure on request, and refuses odd values', () => {
    expect(serializeCookie('kp_session', 'tok_1-2', { maxAge: 60.9, secure: false })).toBe(
      'kp_session=tok_1-2; Path=/; Max-Age=60; HttpOnly; SameSite=Lax',
    );
    expect(serializeCookie('__Host-kp', '', { maxAge: 0, secure: true })).toBe(
      '__Host-kp=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax; Secure',
    );
    expect(() => serializeCookie('a', 'x; Domain=evil', { maxAge: 1, secure: false })).toThrow();
  });
});

describe('CORS', () => {
  it('answers allowed origins only, with credentials when asked', () => {
    const allowed = ['http://localhost:5173'];
    expect(corsHeaders('http://evil.example', allowed)).toEqual({});
    expect(corsHeaders(undefined, allowed)).toEqual({});
    expect(corsHeaders('http://localhost:5173', allowed, { credentials: true })).toMatchObject({
      'access-control-allow-origin': 'http://localhost:5173',
      'access-control-allow-credentials': 'true',
      vary: 'Origin',
    });
  });
});

describe('client address', () => {
  const request = (forwarded?: string) =>
    ({
      headers: forwarded === undefined ? {} : { 'x-forwarded-for': forwarded },
      socket: { remoteAddress: '10.0.0.1' },
    }) as unknown as IncomingMessage;

  it('uses the socket unless a proxy is trusted, then the entry the proxy appended', () => {
    expect(clientAddress(request('1.1.1.1'), false)).toBe('10.0.0.1');
    // A client can put anything first; only the last entry comes from the proxy.
    expect(clientAddress(request('6.6.6.6, 2.2.2.2'), true)).toBe('2.2.2.2');
    expect(clientAddress(request(), true)).toBe('10.0.0.1');
  });
});

describe('safeNext', () => {
  it('keeps paths in the web app and refuses everything else', () => {
    expect(safeNext('/w/abc/n/def?x=1')).toBe('/w/abc/n/def?x=1');
    for (const bad of [
      null,
      '',
      'https://evil.example',
      '//evil.example',
      '/\\evil.example',
      'javascript:alert(1)',
      '/a b',
      `/${'x'.repeat(600)}`,
    ]) {
      expect(safeNext(bad)).toBe('/');
    }
  });
});

describe('rate limiter', () => {
  it('allows `limit` hits per window, then says how long to wait', () => {
    let now = 0;
    const limiter = createRateLimiter(() => now);
    expect([1, 2, 3].map(() => limiter.hit('k', 3, 60_000))).toEqual([0, 0, 0]);
    expect(limiter.hit('k', 3, 60_000)).toBe(60);
    expect(limiter.hit('other', 3, 60_000)).toBe(0);
    now = 45_000;
    expect(limiter.hit('k', 3, 60_000)).toBe(15);
    now = 60_000;
    expect(limiter.hit('k', 3, 60_000)).toBe(0);
  });
});
