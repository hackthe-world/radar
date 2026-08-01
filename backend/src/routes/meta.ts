/**
 * Non-product endpoints: health and the public scan-checks catalogue.
 */

import { json } from '../lib/http.js';
import { capabilitiesFor, PLANS } from '../plans.js';
import type { RequestContext } from '../router.js';
import { ENGINE_VERSION } from '../scanner/index.js';
import { BASE_MAX, BASE_POINT_BUDGET, BONUS_MAX, SCORE_MAX } from '../scanner/scoring.js';

export async function getHealth(context: RequestContext): Promise<Response> {
  // A health check that only returns 200 proves the Worker started, not that it
  // can do its job. This one touches D1.
  let database: 'ok' | 'unreachable' = 'ok';
  try {
    await context.env.DB.prepare('SELECT 1').first();
  } catch {
    database = 'unreachable';
  }

  return json(
    {
      status: database === 'ok' ? 'ok' : 'degraded',
      environment: context.env.ENVIRONMENT,
      engineVersion: ENGINE_VERSION,
      database,
    },
    { status: database === 'ok' ? 200 : 503 },
  );
}

/**
 * The scoring model, served from the same constants the scanner uses. The
 * homepage "checks overview" and the pricing table read this instead of
 * hardcoding a second copy that can drift.
 */
export async function getCatalogue(_context: RequestContext): Promise<Response> {
  return json({
    engineVersion: ENGINE_VERSION,
    scoring: {
      baseMax: BASE_MAX,
      bonusMax: BONUS_MAX,
      max: SCORE_MAX,
      checks: Object.entries(BASE_POINT_BUDGET).map(([id, points]) => ({ id, points })),
      bonusCheck: { id: 'permissions_policy', points: BONUS_MAX },
      grades: [
        { grade: 'S+', min: 101, max: 105 },
        { grade: 'S', min: 93, max: 100 },
        { grade: 'A', min: 85, max: 92 },
        { grade: 'B', min: 75, max: 84 },
        { grade: 'C', min: 65, max: 74 },
        { grade: 'D', min: 50, max: 64 },
        { grade: 'F', min: 0, max: 49 },
      ],
    },
    plans: PLANS.map((plan) => ({ plan, capabilities: capabilitiesFor(plan) })),
  });
}
