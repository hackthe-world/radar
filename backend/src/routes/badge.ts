/**
 * GET /badge/:target — a shields-style grade badge for a host.
 *
 * The distribution bet: a badge sits in a README, on an indexed page, next to a
 * link back here, and it is re-fetched by every person who reads that page.
 *
 * **It never runs a scan.** That is the load-bearing decision in this file. A
 * badge is fetched by crawlers, by proxies, by every CI job that renders a
 * README, and by GitHub's own image cache — none of which are a person asking
 * for a scan. Wiring a scan to that request would turn any repository into a
 * button that fires unlimited scans at a third party's website from Radar's IP
 * range, which is a denial-of-service amplifier with our name on it. It reads
 * the last grade already stored and nothing else.
 *
 * It also only ever shows good news — see `isPublishableGrade`.
 */

import { readLatestGradeForHost } from '../data/scans.js';
import { gradeBadge, isPublishableGrade, unratedBadge } from '../lib/badge.js';
import { parseScanTarget } from '../scanner/target.js';
import type { Grade } from '../scanner/types.js';
import type { RequestContext } from '../router.js';

/**
 * How long a badge may be served from cache.
 *
 * An hour is short enough that fixing your headers shows up the same morning,
 * and long enough that a popular README does not become a query per reader.
 * `stale-while-revalidate` means the slow path is never on a visitor's critical
 * path — a stale badge for a minute is strictly better than a spinner.
 */
const CACHE_SECONDS = 3600;
const STALE_SECONDS = 86400;

function svg(body: string): Response {
  return new Response(body, {
    status: 200,
    headers: {
      'Content-Type': 'image/svg+xml; charset=utf-8',
      'Cache-Control': `public, max-age=${CACHE_SECONDS}, stale-while-revalidate=${STALE_SECONDS}`,
      // An SVG served same-origin is a script execution context if anyone ever
      // navigates directly to it. This one is generated from a fixed template
      // with escaped values, but a security product should not be relying on
      // that alone.
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'",
      'X-Content-Type-Options': 'nosniff',
      // Badges are embedded cross-origin by definition. That is the point.
      'Access-Control-Allow-Origin': '*',
      'Vary': 'Accept-Encoding',
      'X-Robots-Tag': 'noindex',
      'Referrer-Policy': 'no-referrer',
    },
  });
}

export async function getBadge(context: RequestContext): Promise<Response> {
  const { env, params } = context;
  const raw = (params.target ?? '').trim();

  // `/badge/example.com.svg`. The extension is what makes the URL paste-able
  // into Markdown, so it is required rather than optional — a bare host would
  // work in an <img> but not in every renderer, and one canonical spelling is
  // one fewer thing to cache twice.
  if (!raw.toLowerCase().endsWith('.svg')) {
    return svg(unratedBadge('unknown'));
  }
  const requested = raw.slice(0, -4);

  // Anything unparseable gets the same neutral badge as an ungraded host. A
  // badge endpoint that 404s puts a broken image in someone's README, and the
  // person who sees it has no way to tell our bug from their typo.
  let host: string;
  try {
    host = parseScanTarget(requested).host;
  } catch {
    return svg(unratedBadge(requested.slice(0, 64)));
  }

  const latest = await readLatestGradeForHost(env.DB, host);

  if (latest === null || !isPublishableGrade(latest.grade)) {
    return svg(unratedBadge(host));
  }

  return svg(gradeBadge(host, latest.grade as Grade, latest.score));
}
