/**
 * `events` and `analytics_salts` access. Every analytics query lives here.
 *
 * Two responsibilities: write events without ever slowing a user's request
 * down, and answer the questions in `docs/INTENT/METRICS.md` in one round of
 * queries.
 */

import { generateSecretToken } from '../lib/crypto.js';
import { referrerHost, sanitiseProps, visitorHash, type EventName } from '../lib/analytics.js';
import type { LogContext } from '../lib/log.js';
import { logWarn } from '../lib/log.js';

/** UTC date key. Same convention as `scan_quota` — calendar days, never rolling. */
export function utcDay(now: Date): string {
  return now.toISOString().slice(0, 10);
}

function dayOffset(day: string, days: number): string {
  const base = Date.parse(`${day}T00:00:00Z`);
  return new Date(base + days * 86_400_000).toISOString().slice(0, 10);
}

/**
 * How long raw events are kept.
 *
 * Half a year is enough to see a trend and to compare a month against the same
 * month last quarter. Beyond that the rows answer no question anyone is asking,
 * and an analytics table that only ever grows is a bill nobody decided to pay.
 */
export const RETENTION_DAYS = 180;

/**
 * The most events one visitor may write in a day through `POST /api/events`.
 *
 * Generous for a person (a page view per navigation plus a handful of clicks)
 * and cheap to enforce: one indexed COUNT per batch. Server-emitted events are
 * not subject to it — they are already bounded by the scan quota.
 */
export const DAILY_EVENT_CAP = 400;

// --- Daily salt --------------------------------------------------------------

/**
 * In-isolate cache of today's salt.
 *
 * Without it every event costs a D1 read for a value that changes once a day.
 * Keyed by day so a Worker isolate that survives midnight does not keep using
 * yesterday's salt and split one visitor across two identities.
 */
const saltCache = new Map<string, string>();

/**
 * Today's visitor salt, generating it on first use.
 *
 * `INSERT OR IGNORE` then `SELECT` rather than `RETURNING`: two requests can
 * race to be the first of the day, and both must end up with the same salt or
 * the day's visitor counts double. The loser's generated value is discarded.
 */
export async function currentSalt(db: D1Database, day: string, now: number): Promise<string | null> {
  const cached = saltCache.get(day);
  if (cached !== undefined) return cached;

  try {
    const insert = await db
      .prepare('INSERT INTO analytics_salts (day, salt, created_at) VALUES (?1, ?2, ?3) ON CONFLICT (day) DO NOTHING')
      .bind(day, generateSecretToken(), now)
      .run();

    // This branch is reached once per UTC day, by whichever request happens to
    // be first — a daily job without a cron trigger. Awaited rather than left
    // dangling, because an un-awaited promise in a Worker can be cancelled when
    // the request ends, and this is the only chance: tomorrow the row exists and
    // the branch is not taken again.
    if ((insert.meta?.changes ?? 0) > 0) {
      await pruneOldEvents(db, day).catch(() => undefined);
    }

    const row = await db.prepare('SELECT salt FROM analytics_salts WHERE day = ?1').bind(day).first<{ salt: string }>();
    if (row === null) return null;
    // Bound the cache: an isolate that lives for weeks should not hold every
    // salt it has ever seen, and only the current day is ever read.
    if (saltCache.size > 3) saltCache.clear();
    saltCache.set(day, row.salt);
    return row.salt;
  } catch {
    // Analytics must never be the reason a scan fails. No salt means no visitor
    // hash, which means the event still lands without contributing to uniques.
    return null;
  }
}

/**
 * Delete events past the retention window.
 *
 * Called only when a new day's salt row is created, which happens exactly once
 * per day by construction — so this is a daily cron without a cron trigger, and
 * without a scheduled handler that could fire on a Worker holding no traffic.
 * Old salt rows go too: once the events are gone the salt protects nothing, and
 * removing it makes those hashes unrecomputable forever.
 */
export async function pruneOldEvents(db: D1Database, day: string): Promise<number> {
  const cutoff = dayOffset(day, -RETENTION_DAYS);
  const result = await db.prepare('DELETE FROM events WHERE day < ?1').bind(cutoff).run();
  await db.prepare('DELETE FROM analytics_salts WHERE day < ?1').bind(cutoff).run();
  return result.meta?.changes ?? 0;
}

// --- Writing -----------------------------------------------------------------

export interface EventInput {
  name: EventName;
  props?: Record<string, unknown> | null;
  /** Route name the event happened on. Never a path — see migration 0003. */
  surface?: string | null;
}

export interface EventEnvelope {
  db: D1Database;
  now: Date;
  ip: string;
  userAgent: string;
  country: string | null;
  referrer: string | null;
  selfHost: string | null;
  userId: string | null;
  plan: string;
}

interface PreparedEvent {
  name: EventName;
  props: string | null;
  surface: string | null;
}

/**
 * Write a batch of events.
 *
 * Everything that is the same for all of them — the visitor hash, the day, the
 * referrer — is computed once. D1's `batch` runs the inserts in one round trip,
 * so a page view plus a click costs the same as either alone.
 */
export async function recordEvents(envelope: EventEnvelope, events: EventInput[]): Promise<number> {
  if (events.length === 0) return 0;

  const day = utcDay(envelope.now);
  const createdAt = Math.floor(envelope.now.getTime() / 1000);

  const prepared: PreparedEvent[] = events.map((event) => ({
    name: event.name,
    props: sanitiseProps(event.name, event.props ?? null),
    surface: typeof event.surface === 'string' && event.surface.length > 0 ? event.surface.slice(0, 32) : null,
  }));

  const salt = await currentSalt(envelope.db, day, createdAt);
  const visitor = salt === null ? null : await visitorHash(salt, envelope.ip, envelope.userAgent);
  const referrer = referrerHost(envelope.referrer, envelope.selfHost);
  const country = typeof envelope.country === 'string' && /^[A-Z]{2}$/.test(envelope.country) ? envelope.country : null;

  const statement = envelope.db.prepare(
    `INSERT INTO events (name, day, created_at, visitor_hash, user_id, plan, surface, referrer_host, country, props)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)`,
  );

  await envelope.db.batch(
    prepared.map((event) =>
      statement.bind(event.name, day, createdAt, visitor, envelope.userId, envelope.plan, event.surface, referrer, country, event.props),
    ),
  );

  return prepared.length;
}

/** How many events this visitor has already written today. */
export async function eventsWrittenToday(db: D1Database, day: string, visitor: string): Promise<number> {
  const row = await db
    .prepare('SELECT COUNT(*) AS total FROM events WHERE day = ?1 AND visitor_hash = ?2')
    .bind(day, visitor)
    .first<{ total: number }>();
  return row?.total ?? 0;
}

/**
 * Visitor identity for a request, without writing anything.
 *
 * Used by the intake route to apply the daily cap before it accepts a batch.
 */
export async function visitorFor(db: D1Database, now: Date, ip: string, userAgent: string): Promise<string | null> {
  const day = utcDay(now);
  const salt = await currentSalt(db, day, Math.floor(now.getTime() / 1000));
  return salt === null ? null : visitorHash(salt, ip, userAgent);
}

/**
 * Record events from a route without making the caller wait.
 *
 * Analytics is never worth a slower response or a failed request, so this
 * swallows its own errors into a log line. Callers pass it to
 * `ctx.waitUntil()`, which keeps the Worker alive for the write after the
 * response has already gone out.
 */
export function recordQuietly(envelope: EventEnvelope, events: EventInput[], log: LogContext): Promise<void> {
  return recordEvents(envelope, events)
    .then(() => undefined)
    .catch((cause) => {
      logWarn(log, 'analytics_write_failed', {
        events: events.map((event) => event.name),
        reason: cause instanceof Error ? cause.message : String(cause),
      });
    });
}

// --- Reading -----------------------------------------------------------------

export interface DayPoint {
  day: string;
  visitors: number;
  pageViews: number;
  scans: number;
}

export interface NamedCount {
  name: string;
  count: number;
}

export interface StatsWindow {
  /** Inclusive UTC start date. */
  from: string;
  /** Inclusive UTC end date (today). */
  to: string;
  days: number;
  /** How to read `totals.visitors`. Shipped with the data, not just documented. */
  note: string;
}

export interface Stats {
  window: StatsWindow;
  totals: {
    visitors: number;
    pageViews: number;
    scansStarted: number;
    scansCompleted: number;
    scansBlocked: number;
    reportsViewed: number;
    reportsShared: number;
    signInsStarted: number;
    accountsCreated: number;
    sitesSaved: number;
    reservations: number;
  };
  daily: DayPoint[];
  events: NamedCount[];
  referrers: NamedCount[];
  countries: NamedCount[];
  scans: {
    total: number;
    byGrade: NamedCount[];
    medianScore: number | null;
    guest: number;
    account: number;
    distinctHosts: number;
  };
  reservations: {
    total: number;
    byCustomerType: NamedCount[];
    mostWantedFeature: { text: string; at: number }[];
  };
  accounts: {
    total: number;
    createdInWindow: number;
    withAScan: number;
  };
  conversion: {
    /** Share of visitors who started a scan. */
    visitorToScan: number | null;
    /** Share of completed scans whose report was opened again afterwards. */
    scanToReportView: number | null;
    /** Share of visitors who ended up with an account. */
    visitorToAccount: number | null;
    /** Share of visitors who reserved a Plus place. */
    visitorToReservation: number | null;
  };
}

function ratio(numerator: number, denominator: number): number | null {
  if (denominator <= 0) return null;
  return Math.round((numerator / denominator) * 10_000) / 10_000;
}

function counts(rows: { key: string | null; total: number }[]): NamedCount[] {
  return rows.filter((row) => row.key !== null && row.key !== '').map((row) => ({ name: row.key as string, count: row.total }));
}

/**
 * Everything the dashboard shows, in one pass.
 *
 * Written as one `batch` rather than a dozen awaited queries: D1 charges per
 * round trip far more than per row at this size, and a dashboard that takes
 * twelve sequential hops is a dashboard nobody opens.
 */
export async function readStats(db: D1Database, now: Date, days: number): Promise<Stats> {
  const to = utcDay(now);
  const from = dayOffset(to, -(days - 1));
  const fromEpoch = Math.floor(Date.parse(`${from}T00:00:00Z`) / 1000);

  const results = await db.batch([
    db
      .prepare(
        `SELECT day,
                COUNT(DISTINCT visitor_hash) AS visitors,
                SUM(CASE WHEN name = 'page_view' THEN 1 ELSE 0 END) AS page_views,
                SUM(CASE WHEN name = 'scan_completed' THEN 1 ELSE 0 END) AS scans
           FROM events WHERE day >= ?1 GROUP BY day ORDER BY day`,
      )
      .bind(from),
    db.prepare('SELECT name AS key, COUNT(*) AS total FROM events WHERE day >= ?1 GROUP BY name ORDER BY total DESC').bind(from),
    db
      .prepare(
        `SELECT referrer_host AS key, COUNT(*) AS total FROM events
          WHERE day >= ?1 AND referrer_host IS NOT NULL GROUP BY referrer_host ORDER BY total DESC LIMIT 15`,
      )
      .bind(from),
    db
      .prepare(
        `SELECT country AS key, COUNT(*) AS total FROM events
          WHERE day >= ?1 AND country IS NOT NULL GROUP BY country ORDER BY total DESC LIMIT 15`,
      )
      .bind(from),
    db.prepare('SELECT grade AS key, COUNT(*) AS total FROM scans WHERE created_at >= ?1 GROUP BY grade').bind(fromEpoch),
    db
      .prepare(
        `SELECT COUNT(*) AS total,
                SUM(CASE WHEN user_id IS NULL THEN 1 ELSE 0 END) AS guest,
                COUNT(DISTINCT target_host) AS hosts
           FROM scans WHERE created_at >= ?1`,
      )
      .bind(fromEpoch),
    db.prepare('SELECT score FROM scans WHERE created_at >= ?1 ORDER BY score').bind(fromEpoch),
    db
      .prepare('SELECT customer_type AS key, COUNT(*) AS total FROM plus_reservations GROUP BY customer_type ORDER BY total DESC')
      .bind(),
    // Read from the reservation row, not from an event: this is the field
    // METRICS.md calls the highest-value one, and it is worth reading verbatim
    // rather than as a bucketed count.
    db
      .prepare(
        `SELECT most_wanted_feature AS text, created_at AS at FROM plus_reservations
          WHERE most_wanted_feature IS NOT NULL AND most_wanted_feature != ''
          ORDER BY created_at DESC LIMIT 50`,
      )
      .bind(),
    db.prepare('SELECT COUNT(*) AS total, SUM(CASE WHEN created_at >= ?1 THEN 1 ELSE 0 END) AS recent FROM users').bind(fromEpoch),
    db.prepare('SELECT COUNT(DISTINCT user_id) AS total FROM scans WHERE user_id IS NOT NULL').bind(),
  ]);

  /**
   * Rows from the nth statement above.
   *
   * D1 types a batch as one array of one row shape; these eleven statements
   * return eleven different shapes. The cast lives here, once, next to the
   * indices that name what each one is — rather than eleven times at each use.
   */
  const rowsOf = <Row>(index: number): Row[] => (results[index]?.results ?? []) as unknown as Row[];
  const DAILY = 0;
  const EVENT_COUNTS = 1;
  const REFERRERS = 2;
  const COUNTRIES = 3;
  const GRADES = 4;
  const SCAN_TOTALS = 5;
  const SCORES = 6;
  const CUSTOMER_TYPES = 7;
  const FEATURES = 8;
  const ACCOUNT_TOTALS = 9;
  const SCANNING_ACCOUNTS = 10;

  type CountRow = { key: string | null; total: number };

  const daily = rowsOf<{ day: string; visitors: number; page_views: number; scans: number }>(DAILY).map((row) => ({
    day: row.day,
    visitors: row.visitors ?? 0,
    pageViews: row.page_views ?? 0,
    scans: row.scans ?? 0,
  }));

  const events = counts(rowsOf<CountRow>(EVENT_COUNTS));
  const eventTotal = (name: string): number => events.find((entry) => entry.name === name)?.count ?? 0;

  const scores = rowsOf<{ score: number }>(SCORES).map((row) => row.score);
  const medianScore =
    scores.length === 0
      ? null
      : scores.length % 2 === 1
        ? (scores[(scores.length - 1) / 2] as number)
        : Math.round((((scores[scores.length / 2 - 1] as number) + (scores[scores.length / 2] as number)) / 2) * 10) / 10;

  const scanTotals = rowsOf<{ total: number; guest: number; hosts: number }>(SCAN_TOTALS)[0] ?? { total: 0, guest: 0, hosts: 0 };
  const accountTotals = rowsOf<{ total: number; recent: number }>(ACCOUNT_TOTALS)[0] ?? { total: 0, recent: 0 };
  const reservationsByType = counts(rowsOf<CountRow>(CUSTOMER_TYPES));
  const reservationTotal = reservationsByType.reduce((sum, entry) => sum + entry.count, 0);

  // The window's visitor figure is the sum of daily uniques.
  //
  // A `COUNT(DISTINCT visitor_hash)` over the range would return a *larger*
  // number, not a smaller one, because the salt rotates at midnight and the same
  // browser hashes differently tomorrow. There is no query that de-duplicates
  // across days — that is the point of rotating the salt. So this is the honest
  // number, it counts a returning visitor once per day, and `window.note` in the
  // response says so rather than leaving the reader to assume otherwise.
  const windowVisitors = daily.reduce((sum, point) => sum + point.visitors, 0);

  return {
    window: {
      from,
      to,
      days,
      note: 'Visitors are counted per UTC day and summed. Someone who returns on three days counts three times — the identifier rotates at midnight by design.',
    },
    totals: {
      visitors: windowVisitors,
      pageViews: eventTotal('page_view'),
      scansStarted: eventTotal('scan_started'),
      scansCompleted: eventTotal('scan_completed'),
      scansBlocked: eventTotal('scan_blocked'),
      reportsViewed: eventTotal('report_viewed'),
      reportsShared: eventTotal('report_shared'),
      signInsStarted: eventTotal('signin_started'),
      accountsCreated: eventTotal('signin_completed'),
      sitesSaved: eventTotal('site_saved'),
      reservations: eventTotal('plus_reserved'),
    },
    daily,
    events,
    referrers: counts(rowsOf<CountRow>(REFERRERS)),
    countries: counts(rowsOf<CountRow>(COUNTRIES)),
    scans: {
      total: scanTotals.total ?? 0,
      byGrade: counts(rowsOf<CountRow>(GRADES)),
      medianScore,
      guest: scanTotals.guest ?? 0,
      account: (scanTotals.total ?? 0) - (scanTotals.guest ?? 0),
      distinctHosts: scanTotals.hosts ?? 0,
    },
    reservations: {
      total: reservationTotal,
      byCustomerType: reservationsByType,
      mostWantedFeature: rowsOf<{ text: string; at: number }>(FEATURES).map((row) => ({ text: row.text, at: row.at })),
    },
    accounts: {
      total: accountTotals.total ?? 0,
      createdInWindow: accountTotals.recent ?? 0,
      withAScan: rowsOf<{ total: number }>(SCANNING_ACCOUNTS)[0]?.total ?? 0,
    },
    conversion: {
      visitorToScan: ratio(eventTotal('scan_started'), windowVisitors),
      scanToReportView: ratio(eventTotal('report_viewed'), eventTotal('scan_completed')),
      visitorToAccount: ratio(eventTotal('signin_completed'), windowVisitors),
      visitorToReservation: ratio(eventTotal('plus_reserved'), windowVisitors),
    },
  };
}
