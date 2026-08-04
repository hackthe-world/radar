/**
 * The operator dashboard's data.
 *
 * GET /api/stats — visitors, scans, conversions and the Plus reservation
 * answers, over a window. Everything the "should we keep building this?"
 * decision needs, in one response.
 *
 * Not public. See `isAdmin` below for how that is enforced and why it answers
 * 404 rather than 403.
 */

import { readStats, RETENTION_DAYS } from '../data/events.js';
import type { Env } from '../env.js';
import type { Actor } from '../auth.js';
import { notFound } from '../lib/errors.js';
import { json } from '../lib/http.js';
import { parsePositiveInt } from '../lib/validate.js';
import type { RequestContext } from '../router.js';

/** Furthest back a query may reach. Beyond retention there is nothing to read. */
const MAX_DAYS = RETENTION_DAYS;
const DEFAULT_DAYS = 30;

/**
 * Is this caller an operator?
 *
 * Membership is a comma-separated list of **Clerk user ids** in the
 * `ADMIN_CLERK_USER_IDS` var. Not a bearer token, because a token in a var is a
 * password that gets pasted into a terminal and lives in shell history; not the
 * `plan` column, because 'team' is a product tier that will one day belong to a
 * customer. The Clerk id is stable, is already the identity everywhere else in
 * Radar, and revoking access is deleting eleven characters from wrangler.toml.
 *
 * An empty list means nobody, including during a misconfigured deploy. Failing
 * closed is the only sane default for the endpoint that reads every metric.
 */
export function isAdmin(env: Env, actor: Actor): boolean {
  const configured = (env.ADMIN_CLERK_USER_IDS ?? '')
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);

  if (configured.length === 0) return false;
  if (actor.user === null) return false;
  return configured.includes(actor.user.clerkUserId);
}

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
