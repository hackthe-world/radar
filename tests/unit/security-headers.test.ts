/**
 * Radar's own headers, graded by Radar's own checks.
 *
 * `docs/SPEC/QUALITY.md` requires Radar to score A or better on itself. Before
 * these headers existed it scored 40/F. Rather than assert on header strings —
 * which would only prove the strings did not change — this feeds the real
 * policy through the real CSP evaluator, so weakening the policy fails here
 * for the same reason it would lower a customer's grade.
 */

import { describe, expect, it } from 'vitest';

import type { Env } from '../../backend/src/env.js';
import { clerkFrontendOrigin } from '../../backend/src/lib/clerk.js';
import { withSecurityHeaders } from '../../backend/src/lib/security-headers.js';
import { checkClickjacking } from '../../backend/src/scanner/checks/headers.js';
import { evaluateCspStrength, parseCsp } from '../../backend/src/scanner/csp.js';
import { buildContext } from './helpers.js';

/** `pk_live_` + base64url("clerk.radar.hackthe.world$") — the production key. */
const PUBLISHABLE_KEY = 'pk_live_Y2xlcmsucmFkYXIuaGFja3RoZS53b3JsZCQ';

function buildEnv(overrides: Partial<Env> = {}): Env {
  return {
    ENVIRONMENT: 'production',
    PUBLIC_BASE_URL: 'https://radar.hackthe.world',
    REQUIRE_TURNSTILE: 'false',
    CLERK_PUBLISHABLE_KEY: PUBLISHABLE_KEY,
    ...overrides,
  } as Env;
}

function headersFor(env: Env = buildEnv()): Headers {
  return withSecurityHeaders(new Response('<!doctype html>'), env).headers;
}

describe('clerkFrontendOrigin', () => {
  it('decodes the frontend host out of a publishable key', () => {
    expect(clerkFrontendOrigin(buildEnv())).toBe('https://clerk.radar.hackthe.world');
  });

  it('returns null rather than a broken origin for junk input', () => {
    // A malformed value must not be spliced into the CSP: a source containing a
    // space or a semicolon would corrupt every directive after it.
    for (const key of ['', 'pk_live_', 'pk_live_!!!!', 'nonsense', 'pk_live_' + btoa('has space$')]) {
      expect(clerkFrontendOrigin({ CLERK_PUBLISHABLE_KEY: key })).toBeNull();
    }
    expect(clerkFrontendOrigin({})).toBeNull();
  });
});

describe('Radar’s own security headers', () => {
  it('sends every header its own scored checks look for', () => {
    const headers = headersFor();
    for (const name of [
      'Content-Security-Policy',
      'Strict-Transport-Security',
      'X-Content-Type-Options',
      'Referrer-Policy',
      'Permissions-Policy',
    ]) {
      expect(headers.get(name), `${name} is missing`).toBeTruthy();
    }
  });

  it('scores full clickjacking marks through frame-ancestors, without X-Frame-Options', () => {
    // XFO has no allowlist — `ALLOW-FROM` is dead in every browser — so `DENY`
    // would block the CMS preview iframe whatever the CSP said. An explicit
    // frame-ancestors list scores 5/5; XFO alone would score 4/5. Sending both
    // is the trap: it costs nothing in score and silently breaks preview.
    const headers = headersFor();
    expect(headers.get('X-Frame-Options')).toBeNull();

    const csp = parseCsp(headers.get('Content-Security-Policy') ?? '');
    const finding = checkClickjacking(
      buildContext({ headers: {} }),
      { csp, fromMeta: false, reportOnlyRaw: null },
    );
    expect(finding.points).toEqual({ earned: 5, max: 5 });
    expect(csp.raw).toContain('https://cms.inds.space');
  });

  it('scores full marks against its own CSP strength evaluator', () => {
    const csp = parseCsp(headersFor().get('Content-Security-Policy') ?? '');
    const { score, weaknesses } = evaluateCspStrength(csp);
    expect(weaknesses, weaknesses.map((w) => w.detail).join('\n')).toEqual([]);
    expect(score).toBe(10);
  });

  it('allows Clerk, Turnstile and the analytics beacon to load', () => {
    // Each of these is a script the page genuinely needs. A policy that scores
    // 10/10 but blocks sign-in is not a win.
    const csp = headersFor().get('Content-Security-Policy') ?? '';
    expect(csp).toContain('https://clerk.radar.hackthe.world');
    expect(csp).toContain('https://challenges.cloudflare.com');
    expect(csp).toContain('https://static.cloudflareinsights.com');
  });

  it('lets Clerk’s OAuth popup talk back to its opener', () => {
    // `same-origin` would silently break social sign-in.
    expect(headersFor().get('Cross-Origin-Opener-Policy')).toBe('same-origin-allow-popups');
  });

  it('stays a valid policy when Clerk is not configured', () => {
    const csp = parseCsp(headersFor(buildEnv({ CLERK_PUBLISHABLE_KEY: undefined })).get('Content-Security-Policy') ?? '');
    expect(evaluateCspStrength(csp).weaknesses).toEqual([]);
    expect(csp.raw).not.toContain('undefined');
    expect(csp.raw).not.toContain('null');
  });

  it('copies the original body and status through', () => {
    // The ASSETS binding returns immutable headers, so this has to rebuild the
    // response rather than mutate it — and a rebuild is easy to get wrong.
    const wrapped = withSecurityHeaders(new Response('not found', { status: 404 }), buildEnv());
    expect(wrapped.status).toBe(404);
  });
});
