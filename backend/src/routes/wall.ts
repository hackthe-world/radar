/**
 * Wall of Fame endpoints.
 *
 * GET    /api/wall           — the public list
 * POST   /api/wall           — list a site you scanned  { scanId }
 * DELETE /api/wall/:host     — remove your listing
 *
 * The wall publishes other people's domain names on a page Radar controls, so
 * the rules about who may put a name there are the whole feature. Everything
 * else is a table.
 */

import { requireUser } from '../auth.js';
import { findScan } from '../data/scans.js';
import { delistFromWall, listOnWall, readWall, WALL_GRADES } from '../data/wall.js';
import { ApiError } from '../lib/errors.js';
import { json, readJsonObject } from '../lib/http.js';
import { logInfo } from '../lib/log.js';
import { requireString } from '../lib/validate.js';
import { track } from '../track.js';
import type { RequestContext } from '../router.js';

/** Enough to be a wall, few enough that the page stays one request. */
const WALL_LIMIT = 200;

export async function getWall(context: RequestContext): Promise<Response> {
  const entries = await readWall(context.env.DB, WALL_LIMIT);
  return json(
    { entries, grades: WALL_GRADES },
    {
      // The wall changes when somebody opts in, which is rare, and it is the
      // page most likely to be linked from somewhere with traffic.
      headers: { 'Cache-Control': 'public, max-age=300, stale-while-revalidate=3600' },
    },
  );
}

export async function postWall(context: RequestContext): Promise<Response> {
  const { env, actor, now, log } = context;
  const user = requireUser(actor);
  const body = await readJsonObject(context.request);
  const scanId = requireString(body, 'scanId', { max: 64 });

  const lookup = await findScan(env.DB, scanId, Math.floor(now.getTime() / 1000));
  if (lookup.outcome !== 'found') {
    throw new ApiError('not_found', 'That audit does not exist.');
  }
  const { scan } = lookup;

  // Only the account that ran the scan may list the site.
  //
  // This is not proof of domain ownership and does not pretend to be. It is the
  // strongest claim available without a DNS challenge, and it buys the two
  // things that matter: every listing is attached to an accountable account
  // rather than an anonymous request, and a drive-by cannot add a domain it has
  // never even scanned. Guests get a sign-in prompt, which is the correct
  // friction for putting a name on a public page.
  if (scan.userId === null || scan.userId !== user.id) {
    throw new ApiError('not_found', 'That audit does not exist.');
  }

  if (scan.report.outcome !== 'graded') {
    throw new ApiError('bad_request', 'That scan did not produce a grade, so there is nothing to list.');
  }

  if (!WALL_GRADES.includes(scan.grade)) {
    throw new ApiError(
      'bad_request',
      `The Wall of Fame lists ${WALL_GRADES.join(', ')} only. This audit graded ${scan.grade}.`,
      { details: { grade: scan.grade, required: WALL_GRADES } },
    );
  }

  await listOnWall(env.DB, { host: scan.targetHost, userId: user.id, scanId: scan.id, now: Math.floor(now.getTime() / 1000) });

  logInfo(log, 'wall_listed', { host: scan.targetHost, userId: user.id, grade: scan.grade });
  track(context, [{ name: 'wall_listed', props: { grade: scan.grade, plan: actor.plan } }]);

  return json({ host: scan.targetHost, listed: true }, { status: 201 });
}

export async function deleteWallEntry(context: RequestContext): Promise<Response> {
  const { env, params, actor, log } = context;
  const user = requireUser(actor);
  const host = (params.host ?? '').toLowerCase();

  if (host.length === 0 || host.length > 255) {
    throw new ApiError('not_found', 'That listing does not exist.');
  }

  const removed = await delistFromWall(env.DB, host, user.id);
  if (!removed) {
    throw new ApiError('not_found', 'That listing does not exist.');
  }

  logInfo(log, 'wall_delisted', { host, userId: user.id });
  return json({ host, listed: false });
}
