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
  const capabilities = capabilitiesFor(actor.plan);
  const key = subjectKey({ userId: actor.user?.id ?? null, ip: clientIp(request) });
  const quota = await readQuota(env.DB, key, actor.plan, now);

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
