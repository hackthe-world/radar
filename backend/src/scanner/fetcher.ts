/**
 * Outbound HTTP for scans.
 *
 * Every request Radar makes to a scan target goes through here so that timeouts,
 * body size caps, redirect handling and the user agent are decided in one place.
 * Nothing in `checks/` calls `fetch` directly.
 */

import { parseScanTarget } from './target.js';
import type { RedirectHop } from './types.js';

export const SCAN_USER_AGENT =
  'Mozilla/5.0 (compatible; RadarScanner/1.0; +https://radar.hackthe.world/about-the-scanner)';

const REQUEST_TIMEOUT_MS = 10_000;
const MAX_REDIRECTS = 5;
/** 2 MiB of HTML is far more than any check needs and caps memory per scan. */
const MAX_BODY_BYTES = 2 * 1024 * 1024;

export interface ProbeResult {
  ok: true;
  url: string;
  status: number;
  headers: Headers;
  /** Present only when the caller asked for the body. */
  body: string | null;
  /** True when the body was cut off at MAX_BODY_BYTES. */
  bodyTruncated: boolean;
}

export interface ProbeFailure {
  ok: false;
  url: string;
  /** User-safe reason, e.g. "timed out" or "connection refused". */
  reason: string;
}

export type Probe = ProbeResult | ProbeFailure;

function describeFetchFailure(cause: unknown): string {
  const message = cause instanceof Error ? cause.message : String(cause);
  const lower = message.toLowerCase();
  if (lower.includes('timed out') || lower.includes('aborted') || lower.includes('timeout')) {
    return 'the request timed out';
  }
  if (lower.includes('ssl') || lower.includes('tls') || lower.includes('certificate')) {
    return 'the TLS handshake failed';
  }
  if (lower.includes('dns') || lower.includes('name not resolved') || lower.includes('could not be resolved')) {
    return 'the hostname could not be resolved';
  }
  if (lower.includes('refused') || lower.includes('connection')) {
    return 'the connection was refused';
  }
  return 'the request failed';
}

async function readCappedBody(response: Response): Promise<{ body: string; truncated: boolean }> {
  const reader = response.body?.getReader();
  if (!reader) return { body: '', truncated: false };

  const chunks: Uint8Array[] = [];
  let total = 0;
  let truncated = false;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      if (total + value.byteLength > MAX_BODY_BYTES) {
        chunks.push(value.subarray(0, MAX_BODY_BYTES - total));
        truncated = true;
        break;
      }
      chunks.push(value);
      total += value.byteLength;
    }
  } finally {
    await reader.cancel().catch(() => {
      /* the socket is already going away; nothing to recover here */
    });
  }

  const merged = new Uint8Array(chunks.reduce((n, c) => n + c.byteLength, 0));
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  // Never throw on a malformed byte: scan targets ship whatever encoding they
  // like, and a decode error must not fail the whole scan.
  const decoder = new TextDecoder('utf-8', { fatal: false, ignoreBOM: false });
  return { body: decoder.decode(merged), truncated };
}

/**
 * How to reach a scan target.
 *
 * A Worker cannot fetch its own hostname: the subrequest bypasses the Worker
 * and goes to the origin, which on a Workers-only domain does not exist, so it
 * returns 522. Scanning `radar.hackthe.world` therefore graded an error page.
 * When the target host matches `selfHost`, requests go through the `SELF`
 * service binding instead, which invokes this same Worker properly.
 */
export interface Transport {
  /** Hostname this deploy answers on, lowercased. */
  selfHost: string | null;
  /** Service binding pointing back at this Worker. */
  selfBinding: Fetcher | null;
}

export const DIRECT_TRANSPORT: Transport = { selfHost: null, selfBinding: null };

/** True when this URL has to be fetched through the self binding. */
export function isSelfTarget(url: string, transport: Transport): boolean {
  if (transport.selfHost === null || transport.selfBinding === null) return false;
  try {
    return new URL(url).host.toLowerCase() === transport.selfHost;
  } catch {
    return false;
  }
}

export interface ProbeOptions {
  /** Extra request headers, e.g. the CORS `Origin` probe. */
  headers?: Record<string, string>;
  /** Read and return the response body. Defaults to false. */
  readBody?: boolean;
  method?: 'GET' | 'HEAD';
  /** Defaults to a direct fetch. */
  transport?: Transport;
}

/** Single request, no redirect following, hard timeout, capped body. */
export async function probe(url: string, options: ProbeOptions = {}): Promise<Probe> {
  const headers = new Headers({
    'User-Agent': SCAN_USER_AGENT,
    Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    'Accept-Language': 'en-US,en;q=0.9',
    ...(options.headers ?? {}),
  });

  const transport = options.transport ?? DIRECT_TRANSPORT;
  const viaSelf = isSelfTarget(url, transport);

  let response: Response;
  try {
    if (viaSelf) {
      // Service bindings do not accept `cf` options and never traverse a cache,
      // so neither is set here.
      response = await (transport.selfBinding as Fetcher).fetch(url, {
        method: options.method ?? 'GET',
        headers,
        redirect: 'manual',
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } else {
      response = await fetch(url, {
        method: options.method ?? 'GET',
        headers,
        redirect: 'manual',
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        // Always hit the origin: a cached answer would report someone else's headers.
        cf: { cacheTtl: 0, cacheEverything: false },
      });
    }
  } catch (cause) {
    return { ok: false, url, reason: describeFetchFailure(cause) };
  }

  let body: string | null = null;
  let bodyTruncated = false;
  if (options.readBody) {
    const read = await readCappedBody(response);
    body = read.body;
    bodyTruncated = read.truncated;
  } else {
    await response.body?.cancel().catch(() => {
      /* body intentionally discarded */
    });
  }

  return { ok: true, url, status: response.status, headers: response.headers, body, bodyTruncated };
}

export interface FollowResult {
  chain: RedirectHop[];
  /** The response Radar ended on, or the failure that stopped it. */
  final: Probe;
  /** True when MAX_REDIRECTS was hit without reaching a terminal response. */
  exhausted: boolean;
  /** True when the chain revisited a URL it had already requested. */
  looped: boolean;
  /** True when any hop moved from https to http. */
  downgraded: boolean;
}

function resolveLocation(base: string, location: string): string | null {
  try {
    return new URL(location, base).toString();
  } catch {
    return null;
  }
}

/**
 * Follow redirects manually so the full chain is inspectable.
 * Each hop is re-validated against the SSRF rules — a 302 to 169.254.169.254 is
 * exactly the attack this scanner would otherwise enable.
 */
export async function follow(startUrl: string, options: ProbeOptions = {}): Promise<FollowResult> {
  const chain: RedirectHop[] = [];
  const seen = new Set<string>();
  let currentUrl = startUrl;
  let downgraded = false;
  let looped = false;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    // Bodies are read on every hop: whether a response is terminal is only known
    // after it arrives, and a redirect body is a few hundred bytes at most.
    const result = await probe(currentUrl, options);

    if (!result.ok) {
      return { chain, final: result, exhausted: false, looped, downgraded };
    }

    const location = result.headers.get('location');
    const isRedirect = result.status >= 300 && result.status < 400 && location !== null;
    chain.push({ url: currentUrl, status: result.status, location: isRedirect ? location : null });

    if (!isRedirect) {
      return { chain, final: result, exhausted: false, looped, downgraded };
    }
    if (hop === MAX_REDIRECTS) {
      return { chain, final: result, exhausted: true, looped, downgraded };
    }

    const next = resolveLocation(currentUrl, location);
    if (next === null) {
      return { chain, final: result, exhausted: false, looped, downgraded };
    }
    if (currentUrl.startsWith('https://') && next.startsWith('http://')) {
      downgraded = true;
    }
    // Re-apply the SSRF denylist to every hop, not just the first.
    try {
      parseScanTarget(next);
    } catch {
      return {
        chain,
        final: { ok: false, url: next, reason: 'it redirected to an address Radar will not follow' },
        exhausted: false,
        looped,
        downgraded,
      };
    }
    if (seen.has(next)) {
      looped = true;
      return { chain, final: result, exhausted: false, looped, downgraded };
    }
    seen.add(currentUrl);
    currentUrl = next;
  }

  // Unreachable: the loop always returns. Kept explicit rather than assuming.
  return {
    chain,
    final: { ok: false, url: currentUrl, reason: 'the redirect chain did not terminate' },
    exhausted: true,
    looped,
    downgraded,
  };
}
