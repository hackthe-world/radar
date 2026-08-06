/**
 * Radar's own security headers.
 *
 * A scanner that grades other people's headers and sends none of its own is not
 * a credibility problem, it is a correctness problem: `docs/SPEC/QUALITY.md`
 * requires Radar to score **A or better on its own scan**, and without these it
 * scored 40/F — no HSTS, no CSP, no clickjacking protection, no nosniff, no
 * Referrer-Policy, no Permissions-Policy. 55 of 100 points missing.
 *
 * The policy below is written to earn full marks against
 * `backend/src/scanner/checks/csp-checks.ts`, which is the honest way to hold
 * the bar — if a future change weakens it, Radar's own report says so.
 *
 * `style-src 'unsafe-inline'` is deliberate and unpenalised: Radar's own
 * scoring only penalises `'unsafe-inline'` on **script**-src, because inline
 * styles cannot execute code. Clerk injects inline styles; forcing hashes on
 * them would buy nothing.
 */

import type { Env } from '../env.js';
import { clerkFrontendOrigin } from './clerk.js';

/** Turnstile's widget script and the iframe it renders. */
const TURNSTILE_ORIGIN = 'https://challenges.cloudflare.com';
/** Cloudflare Web Analytics, injected at the edge — not by this Worker. */
const INSIGHTS_SCRIPT_ORIGIN = 'https://static.cloudflareinsights.com';
const INSIGHTS_BEACON_ORIGIN = 'https://cloudflareinsights.com';
/** Clerk serves user avatars from its own image hosts. */
const CLERK_IMAGE_ORIGINS = ['https://img.clerk.com', 'https://images.clerk.dev'];
/**
 * The shared HackTheWorld CDN, which serves Radar's mark. A favicon is fetched
 * under `img-src` like any other image, so leaving this out does not degrade
 * gracefully — Chrome blocks the request and the tab shows a blank icon.
 * Declared in `web/src/layouts/BaseLayout.astro` as well; change one, change both.
 */
const BRAND_CDN_ORIGIN = 'https://cdn.hackthe.world';
/**
 * The CMS that renders a live preview of this site in an iframe.
 *
 * This is why there is no `X-Frame-Options` header: XFO has no allowlist —
 * `ALLOW-FROM` was removed from every major browser — so `DENY` would block the
 * CMS no matter what the CSP said. `frame-ancestors` with an explicit origin
 * does the same job with the precision XFO never had, and Radar's own
 * clickjacking check scores a non-wildcard `frame-ancestors` list at full
 * marks. Adding XFO back would cost nothing in score and silently break
 * preview.
 */
const FRAME_ANCESTORS = ['https://cms.inds.space'];

function contentSecurityPolicy(env: Env): string {
  // Derived from CLERK_PUBLISHABLE_KEY rather than hardcoded, so rotating the
  // Clerk instance does not silently break sign-in with a CSP violation that
  // only shows up in the browser console.
  const clerk = clerkFrontendOrigin(env);
  const clerkOrigins = clerk === null ? [] : [clerk];

  const script = ["'self'", ...clerkOrigins, TURNSTILE_ORIGIN, INSIGHTS_SCRIPT_ORIGIN];
  const connect = ["'self'", ...clerkOrigins, TURNSTILE_ORIGIN, INSIGHTS_BEACON_ORIGIN];
  const frame = [TURNSTILE_ORIGIN, ...clerkOrigins];

  return [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    `frame-ancestors ${FRAME_ANCESTORS.join(' ')}`,
    "form-action 'self'",
    `script-src ${script.join(' ')}`,
    `connect-src ${connect.join(' ')}`,
    `frame-src ${frame.join(' ')}`,
    `img-src 'self' data: ${BRAND_CDN_ORIGIN} ${CLERK_IMAGE_ORIGINS.join(' ')}`,
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self' data:",
    "worker-src 'self' blob:",
    'upgrade-insecure-requests',
  ].join('; ');
}

/**
 * Copy Radar's security headers onto a response.
 *
 * Returns a new Response — the one that comes back from the ASSETS binding has
 * immutable headers, so mutating it in place throws.
 */
export function withSecurityHeaders(response: Response, env: Env): Response {
  const headers = new Headers(response.headers);

  headers.set('Content-Security-Policy', contentSecurityPolicy(env));
  headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains; preload');
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  // No X-Frame-Options on purpose — see FRAME_ANCESTORS above.
  headers.set(
    'Permissions-Policy',
    'accelerometer=(), autoplay=(), camera=(), display-capture=(), encrypted-media=(), fullscreen=(self), geolocation=(), gyroscope=(), magnetometer=(), microphone=(), midi=(), payment=(), usb=(), xr-spatial-tracking=()',
  );
  // `same-origin-allow-popups`, not `same-origin`: Clerk opens OAuth in a popup
  // and needs to talk back to the opener. `same-origin` silently breaks it.
  headers.set('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
