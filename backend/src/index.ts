/**
 * Radar Worker entry point.
 *
 * ONE deploy: this Worker serves the API under /api/* and hands everything else
 * to the ASSETS binding (the static frontend). There is no Pages project and no
 * second Worker — see docs/ENGINEERING/ARCHITECTURE.md.
 */

import { GUEST_ACTOR, resolveActor } from './auth.js';
import type { Env } from './env.js';
import { environmentOf } from './env.js';
import { errorResponse } from './lib/http.js';
import { logApiError, logInfo, type LogContext } from './lib/log.js';
import { toApiError } from './lib/errors.js';
import { withSecurityHeaders } from './lib/security-headers.js';
import { Router, type RequestContext } from './router.js';
import { track } from './track.js';
import { getMe } from './routes/account.js';
import { postAuthChallenge } from './routes/challenge.js';
import { postEvents } from './routes/events.js';
import { getCatalogue, getHealth } from './routes/meta.js';
import { plusStatus, reservePlus } from './routes/reservations.js';
import { getBadge } from './routes/badge.js';
import { claimScans, getScan, patchScanExpiry, postScan } from './routes/scan.js';
import { createSite, deleteSite, listSites } from './routes/sites.js';
import { getPublicStats, getStats } from './routes/stats.js';
import { deleteWallEntry, getWall, postWall } from './routes/wall.js';

export const router = new Router()
  .get('/api/health', getHealth)
  .get('/api/catalogue', getCatalogue)
  .post('/api/scan', postScan)
  .get('/api/scan/:id', getScan)
  .patch('/api/scan/:id/expiry', patchScanExpiry)
  .post('/api/scans/claim', claimScans)
  .post('/api/auth/challenge', postAuthChallenge)
  .post('/api/events', postEvents)
  .get('/api/stats', getStats)
  .get('/api/public/stats', getPublicStats)
  .get('/api/me', getMe)
  .get('/api/sites', listSites)
  .post('/api/sites', createSite)
  .delete('/api/sites/:id', deleteSite)
  .get('/api/wall', getWall)
  .post('/api/wall', postWall)
  .delete('/api/wall/:host', deleteWallEntry)
  .post('/api/plus/reserve', reservePlus)
  .get('/api/plus/status', plusStatus)
  // Not under /api/. The URL is pasted into other people's READMEs by hand, so
  // it is short on purpose — see WORKER_PATHS below for how it reaches here.
  .get('/badge/:target', getBadge);

/**
 * Endpoints that must work without a session lookup.
 *
 * `/api/auth/challenge` runs *before* sign-in by definition, so resolving an
 * actor for it would be pointless — and would make a Clerk outage break the
 * bot gate as well as sign-in.
 *
 * `/api/public/stats` returns the same aggregate to everyone, so resolving who
 * is asking would buy a Clerk round trip and change nothing in the response.
 */
const PUBLIC_ROUTES = new Set([
  'GET /api/health',
  'GET /api/catalogue',
  'POST /api/auth/challenge',
  'GET /api/public/stats',
  // Reading the wall is public; listing on it is not. This set is keyed by
  // method as well as path precisely because those two share a URL — keyed by
  // path alone, POST would have resolved as a guest and every opt-in would have
  // failed the sign-in check it is supposed to pass.
  'GET /api/wall',
]);

/**
 * Path prefixes the Worker answers itself. Everything else is the frontend.
 *
 * `/badge/` is here rather than under `/api/` because the URL's whole job is to
 * be typed into a README by a human. Every character is one they have to get
 * right.
 */
const WORKER_PATHS = ['/api/', '/badge/'];

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    // Redirect plain HTTP here, in the Worker, rather than relying only on the
    // Cloudflare edge.
    //
    // In practice the edge handles this before a request ever arrives, so this
    // branch is dead for real traffic. It is not dead for the SELF binding: a
    // self-scan reaches the Worker directly, the edge is not in the path, and
    // without this Radar's own scan saw no http->https redirect and scored 0/5
    // for it — the only check keeping it off S+. Relying on infrastructure you
    // cannot see from inside the request is also just weaker than doing it
    // yourself.
    if (url.protocol === 'http:' && environmentOf(env) !== 'development') {
      url.protocol = 'https:';
      return Response.redirect(url.toString(), 301);
    }

    // Anything that is not the API belongs to the frontend. `run_worker_first`
    // in wrangler.toml means only /api/* reaches here first, but a direct hit on
    // a missing asset falls through, so route it back explicitly.
    //
    // Security headers are added here rather than in the asset pipeline because
    // this is the only place every frontend response passes through. Radar
    // scored 40/F on its own scan until they existed — see
    // backend/src/lib/security-headers.ts.
    if (!WORKER_PATHS.some((prefix) => url.pathname.startsWith(prefix))) {
      return withSecurityHeaders(await env.ASSETS.fetch(request), env);
    }

    const requestId = crypto.randomUUID();
    const log: LogContext = {
      requestId,
      environment: environmentOf(env),
      route: url.pathname,
      method: request.method,
    };

    try {
      const { handler, params } = router.resolve(request.method, url.pathname);

      const now = new Date();
      const isPublic = PUBLIC_ROUTES.has(`${request.method} ${url.pathname}`) || url.pathname.startsWith('/badge/');
      const actor = isPublic ? GUEST_ACTOR : await resolveActor(request, env, now);

      const context: RequestContext = { request, env, ctx, url, params, actor, log, now };

      // A sign-up is visible for exactly one request — the one where the Radar
      // account row was created. Recorded here rather than in a route because
      // no route owns it: Clerk handles registration, and whichever API call
      // the new account happens to make first is the one that sees it.
      if (actor.justCreated) {
        logInfo(log, 'signin_completed', { userId: actor.user?.id });
        track(context, [{ name: 'signin_completed', props: { new_account: true } }]);
      }

      const response = await handler(context);
      response.headers.set('X-Request-Id', requestId);
      return response;
    } catch (thrown) {
      const error = toApiError(thrown);
      // 4xx are the client's problem and would drown the logs; 5xx are ours.
      if (error.status >= 500) logApiError(log, error);
      return errorResponse(error, requestId);
    }
  },
} satisfies ExportedHandler<Env>;
