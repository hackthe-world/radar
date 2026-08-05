/**
 * Account area.
 *
 * GET /api/me — everything the dashboard needs in one request: plan, scans
 * remaining, recent scans and saved websites.
 *
 * Deliberately one endpoint rather than four. The launch dashboard shows all of
 * this on one screen, and four round trips to render one screen is how a fast
 * product stops being one.
 */

import { effectivePlan, isAdmin } from '../auth.js';
import { readQuota, subjectKey } from '../data/quota.js';
import { listSavedSites } from '../data/saved-sites.js';
import { listScansForUser } from '../data/scans.js';
import { clientIp, json } from '../lib/http.js';
import { capabilitiesFor } from '../plans.js';
import type { RequestContext } from '../router.js';

/** History page size when the plan allows unlimited history. */
const UNLIMITED_HISTORY_PAGE = 50;

export async function getMe(context: RequestContext): Promise<Response> {
  const { request, env, actor, now } = context;
  // Served-at, not held. An operator reads their account at the top tier.
  const plan = effectivePlan(env, actor);
  const capabilities = capabilitiesFor(plan);
  const key = subjectKey({ userId: actor.user?.id ?? null, ip: clientIp(request) });
  const read = await readQuota(env.DB, key, plan, now);

  // `used` still counts up for an operator — the scans happened and the row is
  // real. What `unmetered` says is that the count has no consequence, which is
  // why it is reported rather than faked: a dashboard showing "0 remaining" next
  // to a scan form that works is a bug report waiting to be filed.
  //
  // Distinct from `quota.bypassed` on POST /api/scan, which is about one
  // request. This is about standing.
  const quota = { ...read, unmetered: isAdmin(env, actor) };

  if (actor.user === null) {
    return json({
      authenticated: false,
      plan: 'guest',
      capabilities,
      quota,
      recentScans: [],
      savedSites: [],
    });
  }

  const historyLimit = capabilities.scanHistory === null ? UNLIMITED_HISTORY_PAGE : capabilities.scanHistory;
  const nowSeconds = Math.floor(now.getTime() / 1000);

  const [recentScans, savedSites] = await Promise.all([
    historyLimit > 0 ? listScansForUser(env.DB, actor.user.id, historyLimit, nowSeconds) : Promise.resolve([]),
    capabilities.savedSites > 0 ? listSavedSites(env.DB, actor.user.id) : Promise.resolve([]),
  ]);

  return json({
    authenticated: true,
    plan: actor.plan,
    user: {
      id: actor.user.id,
      email: actor.user.email,
      createdAt: actor.user.createdAt,
    },
    capabilities,
    quota,
    recentScans,
    savedSites,
  });
}
