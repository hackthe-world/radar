/**
 * When Radar refuses to grade.
 *
 * The rule is narrow on purpose: a grade is a claim about a website, so Radar
 * makes one only when it received that website's homepage. Everything else —
 * an interstitial, a refusal, an empty stub — is reported as unscannable.
 *
 * The regression this file guards is the one that shipped: `www.amazon.com`
 * answers Radar with HTTP 202 and an empty body, and Radar graded it 44/105 F
 * with `meta.notes` empty. The failure was silent in both directions — header
 * checks failed for want of headers a stub never carries, and the checks that
 * pass on an *absence* of evidence awarded 25 points for a response containing
 * nothing at all.
 */

import { describe, expect, it } from 'vitest';

import { unscannableReason } from '../../backend/src/scanner/context.js';
import type { HttpsObservation } from '../../backend/src/scanner/context.js';

function observation(overrides: Partial<HttpsObservation> = {}): HttpsObservation {
  return {
    reachable: true,
    failureReason: null,
    finalUrl: 'https://example.com/',
    status: 200,
    headers: new Headers(),
    setCookies: [],
    body: '<!doctype html><html><body>hello</body></html>',
    chain: [{ url: 'https://example.com/', status: 200, location: null }],
    exhausted: false,
    looped: false,
    downgraded: false,
    ...overrides,
  };
}

describe('unscannableReason', () => {
  it('grades an ordinary 200 with a body', () => {
    expect(unscannableReason(observation())).toBeNull();
  });

  it('refuses to grade a site that never answered', () => {
    expect(unscannableReason(observation({ reachable: false, status: null, body: null }))).toBe('unreachable');
  });

  it('refuses to grade the exact response amazon.com returns', () => {
    // HTTP 202, text/html, zero bytes. Reproduced against the live site.
    expect(unscannableReason(observation({ status: 202, body: '' }))).toBe('no_page_served');
  });

  it('refuses to grade a 200 whose body is empty or only whitespace', () => {
    expect(unscannableReason(observation({ body: '' }))).toBe('no_page_served');
    expect(unscannableReason(observation({ body: '   \n\t ' }))).toBe('no_page_served');
    expect(unscannableReason(observation({ body: null }))).toBe('no_page_served');
  });

  it('refuses to grade the statuses bot protection answers with', () => {
    // Cloudflare challenges with 403, rate limiters with 429, CloudFront with
    // 202. None of them is the homepage.
    for (const status of [202, 204, 401, 403, 404, 429, 503]) {
      expect(unscannableReason(observation({ status }))).toBe('no_page_served');
    }
  });

  it('prefers "unreachable" when the site never answered at all', () => {
    // Both conditions hold; the more specific cause is the useful one to report.
    expect(unscannableReason(observation({ reachable: false, status: null, body: '' }))).toBe('unreachable');
  });

  it('grades a small but real page', () => {
    // The rule is "was there a page", not "was the page big enough".
    expect(unscannableReason(observation({ body: 'hi' }))).toBeNull();
  });
});
