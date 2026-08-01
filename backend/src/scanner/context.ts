/**
 * Everything one scan observed, gathered once and handed to every check.
 *
 * Checks are pure functions of this object. They never fetch. That keeps the
 * network cost of a scan fixed and makes every check unit-testable from a
 * literal.
 */

import type { HtmlFacts } from './html.js';
import type { ScanTarget } from './target.js';
import type { RedirectHop } from './types.js';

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

/** Case-insensitive header read that tolerates a missing response. */
export function header(context: ScanContext, name: string): string | null {
  return context.https.headers?.get(name) ?? null;
}
