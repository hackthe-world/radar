/**
 * Test helpers for building a ScanContext without touching the network.
 *
 * Every check is a pure function of ScanContext, which is the whole reason the
 * collection phase is separated from the check phase — these tests describe a
 * site by writing down its headers, not by standing up a fixture server.
 */

import type { ScanContext } from '../../backend/src/scanner/context.js';
import { extractHtmlFacts } from '../../backend/src/scanner/html.js';
import type { ScanTarget } from '../../backend/src/scanner/target.js';
import type { Finding } from '../../backend/src/scanner/types.js';

export const TEST_TARGET: ScanTarget = {
  input: 'example.com',
  url: 'https://example.com/',
  host: 'example.com',
};

export interface ContextOverrides {
  headers?: Record<string, string>;
  setCookies?: string[];
  html?: string;
  status?: number;
  reachable?: boolean;
  failureReason?: string;
  http?: Partial<ScanContext['http']>;
  cors?: ScanContext['cors'];
  securityTxt?: ScanContext['securityTxt'];
  directoryListings?: string[];
  chain?: ScanContext['https']['chain'];
  looped?: boolean;
  exhausted?: boolean;
  downgraded?: boolean;
}

/** A site that passes everything, so a test only states what it changes. */
export const PERFECT_HEADERS: Record<string, string> = {
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains; preload',
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
};

export function buildContext(overrides: ContextOverrides = {}): ScanContext {
  const reachable = overrides.reachable ?? true;
  const html = overrides.html ?? '<!doctype html><html><head></head><body>hello</body></html>';
  const headers = new Headers(overrides.headers ?? {});

  return {
    target: TEST_TARGET,
    https: {
      reachable,
      failureReason: reachable ? null : (overrides.failureReason ?? 'the request failed'),
      finalUrl: reachable ? 'https://example.com/' : null,
      status: reachable ? (overrides.status ?? 200) : null,
      headers: reachable ? headers : null,
      setCookies: overrides.setCookies ?? [],
      body: reachable ? html : null,
      // collect() returns an empty chain when nothing ever responded.
      chain: overrides.chain ?? (reachable ? [{ url: 'https://example.com/', status: 200, location: null }] : []),
      exhausted: overrides.exhausted ?? false,
      looped: overrides.looped ?? false,
      downgraded: overrides.downgraded ?? false,
    },
    http: {
      attempted: true,
      reachable: true,
      status: 301,
      location: 'https://example.com/',
      ...(overrides.http ?? {}),
    },
    // collect() never runs the CORS probe when the https fetch failed.
    cors:
      overrides.cors ??
      (reachable
        ? {
            probedOrigin: 'https://cors-probe.radar-scan.invalid',
            allowOrigin: null,
            allowCredentials: null,
            allowMethods: null,
          }
        : null),
    html: reachable ? extractHtmlFacts(html, 'https://example.com/') : null,
    securityTxt: overrides.securityTxt ?? { found: false, path: null, status: null },
    directoryListings: overrides.directoryListings ?? [],
    notes: [],
  };
}

/** Look up one finding by id, failing loudly if the check stopped emitting it. */
export function findingById(findings: Finding[], id: string): Finding {
  const finding = findings.find((candidate) => candidate.id === id);
  if (finding === undefined) throw new Error(`no finding with id "${id}"`);
  return finding;
}
