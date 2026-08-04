/**
 * Recording events from inside a request.
 *
 * One function, because every route that wants to record something wants the
 * same four guarantees and none of them should be a decision at the call site:
 *
 *   * it does not block the response — the write runs under `waitUntil`,
 *   * it cannot fail the request — errors become a log line,
 *   * it carries the caller's identity automatically,
 *   * it is fire-and-forget, so `track(...)` is a statement, not an `await`.
 *
 * Client-reported events go through `POST /api/events` instead. The split is
 * described in `backend/src/lib/analytics.ts`.
 */

import { recordQuietly, type EventInput } from './data/events.js';
import { selfHost } from './env.js';
import { clientIp } from './lib/http.js';
import type { RequestContext } from './router.js';

export function track(context: RequestContext, events: EventInput[]): void {
  if (events.length === 0) return;

  context.ctx.waitUntil(
    recordQuietly(
      {
        db: context.env.DB,
        now: context.now,
        ip: clientIp(context.request),
        userAgent: context.request.headers.get('User-Agent') ?? '',
        country: (context.request.cf?.country as string | undefined) ?? null,
        // Server-emitted events are the result of an API call the page made, so
        // the `Referer` header is Radar's own page and tells us nothing about
        // acquisition. Only `page_view` carries a useful referrer, and that one
        // comes from the browser.
        referrer: null,
        selfHost: selfHost(context.env),
        userId: context.actor.user?.id ?? null,
        plan: context.actor.plan,
      },
      events,
      context.log,
    ),
  );
}
