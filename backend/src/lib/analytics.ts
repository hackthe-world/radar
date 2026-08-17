/**
 * The analytics contract.
 *
 * `docs/INTENT/METRICS.md` names the events and their properties. This file is
 * the executable copy of that table: nothing else in the codebase decides what
 * an event may be called or what it may carry.
 *
 * Two rules shape everything here.
 *
 * **Names are closed.** An unknown event name is rejected, not stored. The
 * failure mode of an open schema is that `signin_completed` and
 * `sign_in_completed` both accumulate and every number is quietly half of what
 * it should be — which is worse than no analytics, because it looks like data.
 *
 * **Trust follows the source.** Events the browser reports are behavioural
 * (a page was viewed, a button was clicked) and nobody gains anything by
 * forging them. Events that state a business outcome — a reservation, a
 * sign-up, a completed scan — are emitted by the Worker from inside the code
 * path that did the thing. `POST /api/events` accepts only the first kind, so
 * a script pointed at it can add noise to a chart but cannot invent a customer.
 */

/** Reported by the browser. Accepted from `POST /api/events`. */
export const CLIENT_EVENTS = [
  'page_view',
  'scan_started',
  'report_shared',
  'upgrade_prompt_shown',
  'upgrade_prompt_clicked',
  'signin_started',
] as const;

/**
 * Emitted by the Worker only. Rejected from `POST /api/events`.
 *
 * Each of these is written from inside the handler that performed the action,
 * so the count is the number of times the thing actually happened rather than
 * the number of times a client said so.
 */
export const SERVER_EVENTS = [
  'scan_completed',
  'scan_blocked',
  'report_viewed',
  'report_expired_hit',
  'report_expiry_set',
  'signin_completed',
  'site_saved',
  'wall_listed',
  'plus_reserved',
] as const;

export type ClientEvent = (typeof CLIENT_EVENTS)[number];
export type ServerEvent = (typeof SERVER_EVENTS)[number];
export type EventName = ClientEvent | ServerEvent;

/**
 * Allowed property keys per event.
 *
 * Anything not listed is dropped silently rather than erroring: a client that
 * is one deploy behind should not have its whole batch refused over a property
 * that has since been renamed.
 *
 * `most_wanted_feature` is deliberately absent from `plus_reserved`, even
 * though METRICS.md lists it. It is free text a person typed, it already lives
 * in `plus_reservations` where it belongs, and `GET /api/stats` reads it from
 * there. Copying it here would put unbounded user-authored text into the
 * analytics table for no gain — and it is exactly the field somebody
 * eventually pastes an email address into.
 */
export const EVENT_PROPERTIES: Record<EventName, readonly string[]> = {
  page_view: ['surface'],
  scan_started: ['authenticated', 'plan'],
  scan_completed: ['grade', 'score', 'duration_ms', 'plan', 'reachable'],
  scan_blocked: ['reason', 'plan'],
  report_viewed: ['is_owner', 'plan', 'age_hours'],
  report_shared: ['method'],
  report_expired_hit: ['plan'],
  // `permanent` distinguishes setting a countdown from cancelling one. Without
  // it, a paid user who tries expiry once and turns it back off is
  // indistinguishable from one who uses it constantly.
  report_expiry_set: ['plan', 'permanent'],
  upgrade_prompt_shown: ['surface', 'reason'],
  upgrade_prompt_clicked: ['surface', 'reason'],
  signin_started: ['screen_hint', 'from_surface'],
  signin_completed: ['new_account'],
  site_saved: ['plan'],
  // Grade, because the interesting question is whether the wall pulls people
  // toward S+ or just collects whoever already cleared A.
  wall_listed: ['grade', 'plan'],
  plus_reserved: ['customer_type', 'position'],
};

const CLIENT_EVENT_SET: ReadonlySet<string> = new Set(CLIENT_EVENTS);
const KNOWN_EVENT_SET: ReadonlySet<string> = new Set([...CLIENT_EVENTS, ...SERVER_EVENTS]);

export function isClientEvent(name: unknown): name is ClientEvent {
  return typeof name === 'string' && CLIENT_EVENT_SET.has(name);
}

export function isKnownEvent(name: unknown): name is EventName {
  return typeof name === 'string' && KNOWN_EVENT_SET.has(name);
}

export type PropertyValue = string | number | boolean;

/** Route names the frontend may report as a surface. Closed, like event names. */
export const SURFACES = ['home', 'scan', 'account', 'plus', 'stats', 'admin', 'wall-of-fame', 'vs', 'not-found'] as const;
const SURFACE_SET: ReadonlySet<string> = new Set(SURFACES);

export function isSurface(value: unknown): value is (typeof SURFACES)[number] {
  return typeof value === 'string' && SURFACE_SET.has(value);
}

/** Longest a property string may be. Long enough for a grade or a reason code. */
const MAX_PROPERTY_LENGTH = 64;
/** Cap on distinct properties per event, so one row cannot become a document. */
const MAX_PROPERTIES = 8;

/**
 * Strip control characters.
 *
 * Done by code point rather than a regex literal so the source file itself
 * never contains the bytes it is filtering out — a file with a raw NUL in it
 * confuses diffs, greps and editors long before anyone reads the regex.
 */
function stripControl(value: string): string {
  let out = '';
  for (const character of value) {
    const code = character.codePointAt(0) ?? 0;
    if (code >= 0x20 && code !== 0x7f) out += character;
  }
  return out;
}

function cleanValue(raw: unknown): PropertyValue | null {
  if (typeof raw === 'boolean') return raw;
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) return null;
    // Three decimals is more precision than any metric here needs, and it stops
    // a float from serialising to twenty characters.
    return Math.round(raw * 1000) / 1000;
  }
  if (typeof raw !== 'string') return null;
  const value = stripControl(raw).trim();
  if (value.length === 0) return null;
  return value.slice(0, MAX_PROPERTY_LENGTH);
}

/**
 * Reduce a caller's properties to the allowed set for this event.
 *
 * Returns `null` rather than `"{}"` when nothing survives, so the column stays
 * NULL instead of filling with empty objects.
 */
export function sanitiseProps(name: EventName, raw: unknown): string | null {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return null;

  const allowed = EVENT_PROPERTIES[name];
  const source = raw as Record<string, unknown>;
  const result: Record<string, PropertyValue> = {};
  let count = 0;

  for (const key of allowed) {
    if (count >= MAX_PROPERTIES) break;
    if (!(key in source)) continue;
    const value = cleanValue(source[key]);
    if (value === null) continue;
    result[key] = value;
    count += 1;
  }

  return count === 0 ? null : JSON.stringify(result);
}

/**
 * Host of a referrer, or null.
 *
 * Host only: a full referrer URL carries the query string of whatever page the
 * visitor came from, which is somebody else's data and occasionally somebody
 * else's session token. Same-origin referrers are dropped too — internal
 * navigation is not traffic acquisition, and counting it would make Radar its
 * own top referrer.
 */
export function referrerHost(raw: unknown, selfHost: string | null): string | null {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > 2048) return null;
  let host: string;
  try {
    host = new URL(raw).host.toLowerCase();
  } catch {
    return null;
  }
  if (host.length === 0 || host.length > 255) return null;
  if (selfHost !== null && host === selfHost.toLowerCase()) return null;
  return host;
}

const encoder = new TextEncoder();

/**
 * Pseudonymous per-day visitor identifier.
 *
 * HMAC of IP + user agent under a salt that is regenerated every UTC day and
 * lives only in D1 (see migration 0003). The IP itself is never stored, and
 * once a day's salt row is gone that day's hashes cannot be recomputed or
 * matched against any other day's — including by us.
 *
 * Truncated to 128 bits because this identifies a browser for 24 hours, not a
 * session, and a shorter column keeps the visitor index small.
 */
export async function visitorHash(salt: string, ip: string, userAgent: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', encoder.encode(salt), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(`${ip}\n${userAgent}`));
  return [...new Uint8Array(signature).slice(0, 16)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}
