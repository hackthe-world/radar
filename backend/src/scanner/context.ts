/**
 * Everything one scan observed, gathered once and handed to every check.
 *
 * Checks are pure functions of this object. They never fetch. That keeps the
 * network cost of a scan fixed and makes every check unit-testable from a
 * literal.
 */

import type { HtmlFacts } from './html.js';
import type { ScanTarget } from './target.js';
import type { RedirectHop, UnscannableReason } from './types.js';

export interface HttpsObservation {
  /** A response came back over https. */
  reachable: boolean;
  /** User-safe reason when `reachable` is false. */
  failureReason: string | null;
  finalUrl: string | null;
  status: number | null;
  /** Response headers of the terminal response. */
  headers: Headers | null;
  /** Every `Set-Cookie` header on the terminal response. */
  setCookies: string[];
  body: string | null;
  chain: RedirectHop[];
  exhausted: boolean;
  looped: boolean;
  downgraded: boolean;
}

export interface HttpObservation {
  /** A plain-http request was made. False when the target was https-only input. */
  attempted: boolean;
  reachable: boolean;
  status: number | null;
  /** `Location` header, absolute where resolvable. */
  location: string | null;
}

export interface CorsObservation {
  /** The `Origin` value Radar sent. */
  probedOrigin: string;
  allowOrigin: string | null;
  allowCredentials: string | null;
  allowMethods: string | null;
}

export interface SecurityTxtObservation {
  found: boolean;
  /** Path it was found at, e.g. "/.well-known/security.txt". */
  path: string | null;
  status: number | null;
}

export interface ScanContext {
  target: ScanTarget;
  https: HttpsObservation;
  http: HttpObservation;
  cors: CorsObservation | null;
  html: HtmlFacts | null;
  securityTxt: SecurityTxtObservation | null;
  /** Same-origin directories that returned an auto-generated index. */
  directoryListings: string[];
  /** Non-fatal collection problems, surfaced in `report.meta.notes`. */
  notes: string[];
}

/**
 * Did Radar actually see the site's homepage?
 *
 * This exists because a scan can succeed at the HTTP level and still never
 * observe the site. `www.amazon.com` answers Radar with **HTTP 202 and an empty
 * body** — CloudFront bot mitigation, not a page. Every header check then fails
 * for want of headers the stub was never going to carry, and the checks that
 * pass on an *absence* of evidence — no cookies to misconfigure, no mixed
 * content to find — hand out full marks for a response containing nothing.
 * Amazon scored 44/105 and an F that described a bot wall.
 *
 * The same shape catches Cloudflare's `Just a moment`, Akamai and PerimeterX
 * interstitials, and anything answering 403/429 to a scanner.
 *
 * A grade is a claim about a site. Radar makes no such claim when it never saw
 * one — see `docs/DECISIONS/0010-no-grade-without-a-page.md`.
 */
export function unscannableReason(https: HttpsObservation): UnscannableReason | null {
  if (!https.reachable) return 'unreachable';
  // Anything other than a plain 200 is an interstitial, an error, or a refusal.
  // A homepage answers 200; a bot wall answers 202, 403 or 429.
  if (https.status !== 200) return 'no_page_served';
  // A 200 with nothing in it is a stub. Amazon's is literally zero bytes.
  if ((https.body ?? '').trim().length === 0) return 'no_page_served';
  return null;
}

/** Case-insensitive header read that tolerates a missing response. */
export function header(context: ScanContext, name: string): string | null {
  return context.https.headers?.get(name) ?? null;
}
