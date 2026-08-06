/**
 * Non-product endpoints: health and the public scan-checks catalogue.
 */

import { turnstileRequired } from '../env.js';
import { json } from '../lib/http.js';
import { capabilitiesFor, PLANS } from '../plans.js';
import type { RequestContext } from '../router.js';
import { ENGINE_VERSION } from '../scanner/index.js';
import { BASE_MAX, BASE_POINT_BUDGET, BONUS_MAX, SCORE_CEILING, SCORE_SCALE } from '../scanner/scoring.js';

export async function getHealth(context: RequestContext): Promise<Response> {
  // A health check that only returns 200 proves the Worker started, not that it
  // can do its job. `SELECT 1` is barely better: it succeeds against a database
  // with no schema, which is exactly the state a fresh deploy is in before
  // migrations run — and then every scan 500s while health reports "ok".
  // Querying a real table catches that.
  let database: 'ok' | 'schema_missing' | 'unreachable' = 'ok';
  try {
    await context.env.DB.prepare('SELECT COUNT(*) AS total FROM scans').first();
  } catch (cause) {
    database = String(cause).includes('no such table') ? 'schema_missing' : 'unreachable';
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
export async function getCatalogue(context: RequestContext): Promise<Response> {
  return json({
    engineVersion: ENGINE_VERSION,
    clerk: { publishableKey: context.env.CLERK_PUBLISHABLE_KEY || null },
    // Public configuration, not secrets. `required` tells the frontend whether a
    // missing token will actually be rejected, so it can render the widget as
    // blocking or advisory without a second copy of the REQUIRE_TURNSTILE flag.
    turnstile: {
      siteKey: context.env.TURNSTILE_SITE_KEY || null,
      required: turnstileRequired(context.env),
    },
    scoring: {
      baseMax: BASE_MAX,
      bonusMax: BONUS_MAX,
      max: SCORE_SCALE,
      checks: Object.entries(BASE_POINT_BUDGET).map(([id, points]) => ({ id, points })),
      bonusCheck: { id: 'permissions_policy', points: BONUS_MAX },
      grades: [
        { grade: 'S+', min: 101, max: SCORE_CEILING },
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
