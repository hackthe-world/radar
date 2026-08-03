/**
 * Saved websites.
 *
 * GET    /api/sites      — list
 * POST   /api/sites      — save one
 * DELETE /api/sites/:id  — remove one
 */

import { requireUser } from '../auth.js';
import { addSavedSite, listSavedSites, removeSavedSite } from '../data/saved-sites.js';
import { notFound } from '../lib/errors.js';
import { json, readJsonObject } from '../lib/http.js';
import { optionalString, requireString } from '../lib/validate.js';
import type { RequestContext } from '../router.js';
import { parseScanTarget } from '../scanner/target.js';
import { track } from '../track.js';

export async function listSites(context: RequestContext): Promise<Response> {
  const user = requireUser(context.actor);
  const sites = await listSavedSites(context.env.DB, user.id);
  return json({ sites });
}

export async function createSite(context: RequestContext): Promise<Response> {
  const user = requireUser(context.actor);
  const body = await readJsonObject(context.request);

  // Reuse the scan target parser so a saved site is always something Radar can
  // actually scan, normalised the same way.
  const target = parseScanTarget(requireString(body, 'host', { max: 255 }));
  const label = optionalString(body, 'label', { max: 60 });

  const site = await addSavedSite(context.env.DB, {
    userId: user.id,
    plan: context.actor.plan,
    host: target.host,
    label,
    now: Math.floor(context.now.getTime() / 1000),
  });

  // The "saved" half of the north star. The host is not recorded — the saved
  // site itself is in `saved_sites`; this only says that saving happened.
  track(context, [{ name: 'site_saved', surface: 'account', props: { plan: context.actor.plan } }]);

  return json({ site }, { status: 201 });
}

export async function deleteSite(context: RequestContext): Promise<Response> {
  const user = requireUser(context.actor);
  const id = context.params.id ?? '';
  const removed = await removeSavedSite(context.env.DB, user.id, id);
  if (!removed) throw notFound('That saved website does not exist.');
  return json({ removed: true });
}
