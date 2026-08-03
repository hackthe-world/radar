/**
 * Event intake.
 *
 * POST /api/events — record browser-reported events.
 *
 * Deliberately forgiving. A malformed or unknown event is dropped, not
 * rejected: a client one deploy behind, an ad blocker mangling a request, or a
 * property that has since been renamed should cost a data point, never a visible
 * error on a page someone is trying to use. The only thing this endpoint refuses
 * outright is an attempt to write a server-owned event name.
 */

import { selfHost } from '../env.js';
import { DAILY_EVENT_CAP, eventsWrittenToday, recordEvents, utcDay, visitorFor, type EventInput } from '../data/events.js';
import { isClientEvent, isSurface } from '../lib/analytics.js';
import { ApiError } from '../lib/errors.js';
import { clientIp, json, readJsonObject } from '../lib/http.js';
import { logWarn } from '../lib/log.js';
import type { RequestContext } from '../router.js';

/** Most events one request may carry. A page view plus its clicks, not a dump. */
const MAX_BATCH = 10;

export async function postEvents(context: RequestContext): Promise<Response> {
  const { request, env, actor, now, log } = context;
  const body = await readJsonObject(request);

  const raw = Array.isArray(body.events) ? body.events.slice(0, MAX_BATCH) : [];
  const events: EventInput[] = [];

  for (const entry of raw) {
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const candidate = entry as Record<string, unknown>;

    // A server-owned name arriving here is not a mistake a real client makes.
    // Refuse the whole request rather than silently dropping it, so the one
    // person who ever sees this — someone probing the endpoint — gets told no
    // instead of a 202 that looks like it worked.
    if (candidate.name === 'plus_reserved' || candidate.name === 'signin_completed' || candidate.name === 'scan_completed') {
      throw new ApiError('bad_request', 'That event is recorded by the server, not the browser.', { details: { field: 'name' } });
    }
    if (!isClientEvent(candidate.name)) continue;

    events.push({
      name: candidate.name,
      props: candidate.props as Record<string, unknown> | null,
      surface: isSurface(candidate.surface) ? candidate.surface : null,
    });
  }

  if (events.length === 0) return json({ recorded: 0 }, { status: 202 });

  const ip = clientIp(request);
  const userAgent = request.headers.get('User-Agent') ?? '';
  const day = utcDay(now);

  // The cap is per visitor per day, checked before the write. A visitor with no
  // hash (the salt could not be read) is let through: the alternative is
  // dropping every event during a D1 hiccup.
  const visitor = await visitorFor(env.DB, now, ip, userAgent);
  if (visitor !== null) {
    const already = await eventsWrittenToday(env.DB, day, visitor);
    if (already >= DAILY_EVENT_CAP) {
      logWarn(log, 'analytics_cap_reached', { day, already });
      return json({ recorded: 0, capped: true }, { status: 202 });
    }
  }

  const recorded = await recordEvents(
    {
      db: env.DB,
      now,
      ip,
      userAgent,
      country: (request.cf?.country as string | undefined) ?? null,
      // The referrer comes from the body, not the `Referer` header: this is a
      // same-origin fetch from a single-page app, so the header always says
      // "radar.hackthe.world" no matter where the visitor actually came from.
      // Only the page knows, and `referrerHost` drops same-origin values anyway.
      referrer: typeof body.referrer === 'string' ? body.referrer : null,
      selfHost: selfHost(env),
      userId: actor.user?.id ?? null,
      plan: actor.plan,
    },
    events,
  );

  return json({ recorded }, { status: 202 });
}
