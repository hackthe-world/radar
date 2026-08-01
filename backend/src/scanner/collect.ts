/**
 * Observation phase: every network request one scan makes, in one place.
 *
 * Budget per scan (worst case): 1 http probe + up to 6 https hops +
 * 1 CORS probe + 1 security.txt + 3 directory probes = 12 requests.
 * Everything is bounded so a slow target cannot hold a Worker invocation open.
 */

import { extractHtmlFacts } from './html.js';
import { follow, probe } from './fetcher.js';
import type { CorsObservation, HttpObservation, HttpsObservation, ScanContext, SecurityTxtObservation } from './context.js';
import type { ScanTarget } from './target.js';

/**
 * The Origin Radar presents for the CORS probe. It must be an origin the target
 * could not plausibly have allowlisted, so that a reflection is unambiguous.
 */
const CORS_PROBE_ORIGIN = 'https://cors-probe.radar-scan.invalid';

const SECURITY_TXT_PATHS = ['/.well-known/security.txt', '/security.txt'];

function readSetCookies(headers: Headers): string[] {
  // getSetCookie() preserves each header separately; the plain get() fallback
  // returns them comma-joined, which is unsplittable without corrupting dates.
  const withGetter = headers as Headers & { getSetCookie?: () => string[] };
  if (typeof withGetter.getSetCookie === 'function') {
    return withGetter.getSetCookie();
  }
  const single = headers.get('set-cookie');
  return single === null ? [] : [single];
}

async function observeHttps(target: ScanTarget): Promise<HttpsObservation> {
  const result = await follow(target.url, { readBody: true });
  const { final } = result;

  if (!final.ok) {
    return {
      reachable: false,
      failureReason: final.reason,
      finalUrl: null,
      status: null,
      headers: null,
      setCookies: [],
      body: null,
      chain: result.chain,
      exhausted: result.exhausted,
      looped: result.looped,
      downgraded: result.downgraded,
    };
  }

  return {
    reachable: true,
    failureReason: null,
    finalUrl: final.url,
    status: final.status,
    headers: final.headers,
    setCookies: readSetCookies(final.headers),
    body: final.body,
    chain: result.chain,
    exhausted: result.exhausted,
    looped: result.looped,
    downgraded: result.downgraded,
  };
}

async function observeHttp(target: ScanTarget): Promise<HttpObservation> {
  const result = await probe(`http://${target.host}/`);
  if (!result.ok) {
    return { attempted: true, reachable: false, status: null, location: null };
  }
  const location = result.headers.get('location');
  let absolute: string | null = null;
  if (location !== null) {
    try {
      absolute = new URL(location, `http://${target.host}/`).toString();
    } catch {
      absolute = location;
    }
  }
  return { attempted: true, reachable: true, status: result.status, location: absolute };
}

async function observeCors(url: string): Promise<CorsObservation | null> {
  const result = await probe(url, { headers: { Origin: CORS_PROBE_ORIGIN } });
  if (!result.ok) return null;
  return {
    probedOrigin: CORS_PROBE_ORIGIN,
    allowOrigin: result.headers.get('access-control-allow-origin'),
    allowCredentials: result.headers.get('access-control-allow-credentials'),
    allowMethods: result.headers.get('access-control-allow-methods'),
  };
}

async function observeSecurityTxt(origin: string): Promise<SecurityTxtObservation> {
  for (const path of SECURITY_TXT_PATHS) {
    const result = await probe(`${origin}${path}`, { readBody: true });
    if (!result.ok) continue;
    // A site with a catch-all route returns 200 HTML for everything. security.txt
    // is a directives file, so require at least one directive line to count it.
    const looksLikeSecurityTxt = /^\s*(contact|expires|encryption|policy|acknowledgments|preferred-languages)\s*:/im.test(
      result.body ?? '',
    );
    if (result.status === 200 && looksLikeSecurityTxt) {
      return { found: true, path, status: result.status };
    }
  }
  return { found: false, path: null, status: null };
}

const DIRECTORY_INDEX_MARKERS = ['<title>index of /', 'directory listing for', '<h1>index of /', '[to parent directory]'];

async function observeDirectoryListings(directories: string[]): Promise<string[]> {
  const found: string[] = [];
  for (const directory of directories) {
    const result = await probe(directory, { readBody: true });
    if (!result.ok || result.status !== 200) continue;
    const head = (result.body ?? '').slice(0, 4096).toLowerCase();
    if (DIRECTORY_INDEX_MARKERS.some((marker) => head.includes(marker))) {
      found.push(directory);
    }
  }
  return found;
}

/** Run every observation for one target and return the context checks read from. */
export async function collect(target: ScanTarget): Promise<ScanContext> {
  const notes: string[] = [];

  // The https fetch decides whether anything else is worth doing, so it goes
  // first; the http probe is independent and runs alongside it.
  const [https, http] = await Promise.all([observeHttps(target), observeHttp(target)]);

  const context: ScanContext = {
    target,
    https,
    http,
    cors: null,
    html: null,
    securityTxt: null,
    directoryListings: [],
    notes,
  };

  if (!https.reachable) {
    notes.push(`HTTPS request failed: ${https.failureReason ?? 'unknown reason'}. Header checks could not run.`);
    return context;
  }

  const finalUrl = https.finalUrl ?? target.url;
  const contentType = https.headers?.get('content-type') ?? '';

  // A 5xx response still has headers, and scoring them is defensible — that is
  // what the server is sending. But they are an error page's headers, which are
  // often set by the CDN rather than the site, so the score may not describe the
  // real site at all. Say so rather than reporting a confident wrong grade.
  if (https.status !== null && https.status >= 500) {
    notes.push(
      `The site returned HTTP ${https.status}, so these findings describe an error page rather than the real homepage. Re-scan when the site is healthy.`,
    );
  }
  if (https.body !== null && contentType.toLowerCase().includes('html')) {
    context.html = extractHtmlFacts(https.body, finalUrl);
  } else if (https.body !== null) {
    notes.push(`The homepage returned ${contentType || 'an unknown content type'}, so HTML-based checks were skipped.`);
  }

  let origin: string;
  try {
    origin = new URL(finalUrl).origin;
  } catch {
    origin = target.url.replace(/\/$/, '');
  }

  const [cors, securityTxt, directoryListings] = await Promise.all([
    observeCors(finalUrl),
    observeSecurityTxt(origin),
    observeDirectoryListings(context.html?.assetDirectories ?? []),
  ]);

  context.cors = cors;
  context.securityTxt = securityTxt;
  context.directoryListings = directoryListings;

  if (cors === null) notes.push('The cross-origin probe did not complete, so CORS behaviour is unknown.');
  if (context.html?.looksLikeDirectoryIndex === true) {
    notes.push('The homepage itself looks like an automatic directory index rather than a real page.');
  }

  return context;
}
