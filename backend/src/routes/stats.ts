/**
 * Statistics, in two flavours with two different audiences.
 *
 * GET /api/stats        — the operator dashboard. Visitors, scans, conversions
 *                         and the Plus reservation answers, over a window.
 *                         Everything the "should we keep building this?"
 *                         decision needs, in one response. **Not public** — see
 *                         `isAdmin` for how that is enforced and why it answers
 *                         404 rather than 403.
 * GET /api/public/stats — the grade distribution behind `/stats`. Public,
 *                         unauthenticated, and aggregate only.
 *
 * The two live in one file because they answer the same question at different
 * resolutions, and keeping them adjacent makes it obvious which one a new field
 * belongs in. The rule for the public one is in `getPublicStats`.
 */

import { readStats, RETENTION_DAYS } from '../data/events.js';
import { readGradeDistribution } from '../data/scans.js';
import { isAdmin } from '../auth.js';
import { notFound } from '../lib/errors.js';
import { json } from '../lib/http.js';
import { parsePositiveInt } from '../lib/validate.js';
import type { RequestContext } from '../router.js';

/** Furthest back a query may reach. Beyond retention there is nothing to read. */
const MAX_DAYS = RETENTION_DAYS;
const DEFAULT_DAYS = 30;

export async function getStats(context: RequestContext): Promise<Response> {
  // 404, not 403.
  //
  // A 403 confirms that an operator dashboard lives at this path, which is an
  // invitation to go looking for the way in. There is nothing to gain from
  // telling a stranger the endpoint exists — and the one person who legitimately
  // gets a 404 here is looking at the /admin page, which explains it.
  if (!isAdmin(context.env, context.actor)) throw notFound('No such endpoint.');

  const days = parsePositiveInt(context.url.searchParams.get('days'), DEFAULT_DAYS, MAX_DAYS);
  const stats = await readStats(context.env.DB, context.now, days);

  return json({ ...stats, retentionDays: RETENTION_DAYS });
}

/**
 * How long a public stats response may be reused.
 *
 * Five minutes. This is the only unauthenticated endpoint that runs an
 * aggregate over the whole `scans` table, so it is the one a stranger can point
 * a loop at; a cached response means the hundredth request in a minute costs
 * nothing. The number moves slowly enough that five-minute-old counts are not
 * meaningfully different from live ones.
 */
const PUBLIC_STATS_MAX_AGE = 300;

/**
 * The grade distribution behind `/stats`.
 *
 * **The rule for this endpoint: counts only, never a website.** A public page
 * naming which domains hold an F would be a target list assembled out of other
 * people's scans — the same reason `/scan/:id` is `noindex` and `robots.txt`
 * disallows it. Aggregate counts carry the argument ("most sites score badly")
 * without naming a single site, so that is all this returns.
 *
 * Unauthenticated on purpose. The point of publishing it is that a stranger who
 * has not scanned anything can see the shape of the results and recognise their
 * own site in it.
 */
export async function getPublicStats(context: RequestContext): Promise<Response> {
  const distribution = await readGradeDistribution(context.env.DB);

  return json(
    {
      sites: distribution.sites,
      grades: distribution.bands,
      generatedAt: Math.floor(context.now.getTime() / 1000),
    },
    { headers: { 'Cache-Control': `public, max-age=${PUBLIC_STATS_MAX_AGE}` } },
  );
}
