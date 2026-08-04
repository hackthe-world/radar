/**
 * Routing and the open-redirect guard on sign-in.
 */

import { describe, expect, it } from 'vitest';

import worker from '../../backend/src/index.js';
import type { Env } from '../../backend/src/env.js';
import { ApiError } from '../../backend/src/lib/errors.js';
import { safeReturnPath } from '../../backend/src/lib/cookies.js';
import { Router } from '../../backend/src/router.js';
import { DIRECT_TRANSPORT, isSelfTarget } from '../../backend/src/scanner/fetcher.js';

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

describe('plain HTTP entry', () => {
  const assets = { fetch: async () => new Response('asset') } as unknown as Fetcher;

  it('keeps localhost usable for development', async () => {
    const response = await worker.fetch(
      new Request('http://localhost:8787/account'),
      { ENVIRONMENT: 'development', ASSETS: assets } as Env,
      {} as ExecutionContext,
    );
    expect(response.status).toBe(200);
  });

  it('still redirects production traffic to HTTPS', async () => {
    const response = await worker.fetch(
      new Request('http://radar.hackthe.world/account'),
      { ENVIRONMENT: 'production', ASSETS: assets } as Env,
      {} as ExecutionContext,
    );
    expect(response.status).toBe(301);
    expect(response.headers.get('location')).toBe('https://radar.hackthe.world/account');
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

describe('self-target detection', () => {
  const transport = { selfHost: 'radar.hackthe.world', selfBinding: {} as Fetcher };

  it('routes the deploy’s own hostname through the self binding', () => {
    // Without this, a Worker fetching its own hostname bypasses itself, reaches
    // a non-existent origin and returns 522 — so Radar graded an error page.
    expect(isSelfTarget('https://radar.hackthe.world/', transport)).toBe(true);
    expect(isSelfTarget('http://radar.hackthe.world/.well-known/security.txt', transport)).toBe(true);
  });

  it('leaves every other host on a direct fetch', () => {
    expect(isSelfTarget('https://example.com/', transport)).toBe(false);
    expect(isSelfTarget('https://evil-radar.hackthe.world/', transport)).toBe(false);
    expect(isSelfTarget('https://radar.hackthe.world.evil.com/', transport)).toBe(false);
  });

  it('is inert when the binding or host is missing', () => {
    expect(isSelfTarget('https://radar.hackthe.world/', DIRECT_TRANSPORT)).toBe(false);
    expect(isSelfTarget('https://radar.hackthe.world/', { selfHost: 'radar.hackthe.world', selfBinding: null })).toBe(false);
  });

  it('does not throw on a malformed URL', () => {
    expect(isSelfTarget('not a url', transport)).toBe(false);
  });
});
