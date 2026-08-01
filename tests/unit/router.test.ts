/**
 * Routing and the open-redirect guard on sign-in.
 */

import { describe, expect, it } from 'vitest';

import { ApiError } from '../../backend/src/lib/errors.js';
import { safeReturnPath, parseOauthStateCookie } from '../../backend/src/lib/cookies.js';
import { Router } from '../../backend/src/router.js';

const ok = () => new Response('ok');

function buildRouter(): Router {
  return new Router()
    .get('/api/health', ok)
    .post('/api/scan', ok)
    .get('/api/scan/:id', ok)
    .delete('/api/sites/:id', ok);
}

describe('router', () => {
  const router = buildRouter();

  it('matches a static path', () => {
    expect(router.resolve('GET', '/api/health').handler).toBe(ok);
  });

  it('extracts a path parameter', () => {
    expect(router.resolve('GET', '/api/scan/abc123').params).toEqual({ id: 'abc123' });
  });

  it('decodes a percent-encoded parameter', () => {
    expect(router.resolve('GET', '/api/scan/a%2Fb').params).toEqual({ id: 'a/b' });
  });

  it('does not let a parameter swallow extra segments', () => {
    expect(() => router.resolve('GET', '/api/scan/abc/extra')).toThrow(ApiError);
  });

  it('answers 405 for a known path with the wrong method, not 404', () => {
    // Collapsing these would tell a client the endpoint does not exist when it does.
    let thrown: unknown;
    try {
      router.resolve('DELETE', '/api/health');
    } catch (error) {
      thrown = error;
    }
    expect((thrown as ApiError).code).toBe('method_not_allowed');
    expect((thrown as ApiError).status).toBe(405);
  });

  it('answers 404 for an unknown path', () => {
    let thrown: unknown;
    try {
      router.resolve('GET', '/api/nope');
    } catch (error) {
      thrown = error;
    }
    expect((thrown as ApiError).code).toBe('not_found');
    expect((thrown as ApiError).status).toBe(404);
  });

  it('routes the same path to different handlers by method', () => {
    expect(() => router.resolve('POST', '/api/scan')).not.toThrow();
    expect(() => router.resolve('GET', '/api/scan')).toThrow(ApiError);
  });

  it('lists its patterns for the surface-drift check', () => {
    expect(router.patterns()).toContain('GET /api/scan/:id');
  });
});

describe('safeReturnPath', () => {
  it('allows a same-site path', () => {
    expect(safeReturnPath('/dashboard')).toBe('/dashboard');
    expect(safeReturnPath('/scan/abc?claim=xyz')).toBe('/scan/abc?claim=xyz');
  });

  it('rejects absolute URLs', () => {
    expect(safeReturnPath('https://evil.example/steal')).toBe('/');
    expect(safeReturnPath('http://evil.example')).toBe('/');
  });

  it('rejects protocol-relative URLs, the classic open-redirect bypass', () => {
    expect(safeReturnPath('//evil.example/steal')).toBe('/');
    expect(safeReturnPath('/\\evil.example')).toBe('/');
  });

  it('falls back to the root for empty or missing input', () => {
    expect(safeReturnPath(null)).toBe('/');
    expect(safeReturnPath('')).toBe('/');
  });

  it('rejects an absurdly long path', () => {
    expect(safeReturnPath(`/${'a'.repeat(600)}`)).toBe('/');
  });
});

describe('oauth state cookie', () => {
  it('splits the nonce from the return path', () => {
    expect(parseOauthStateCookie('abc123./dashboard')).toEqual({ nonce: 'abc123', returnTo: '/dashboard' });
  });

  it('keeps dots inside the return path', () => {
    expect(parseOauthStateCookie('abc./scan/a.b.c')).toEqual({ nonce: 'abc', returnTo: '/scan/a.b.c' });
  });

  it('rejects a malformed cookie', () => {
    expect(parseOauthStateCookie(null)).toBeNull();
    expect(parseOauthStateCookie('nodot')).toBeNull();
    expect(parseOauthStateCookie('.leading')).toBeNull();
  });
});
