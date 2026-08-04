/**
 * Daily scan quota.
 *
 * Counted in D1 rather than KV because the limit is what separates plans — an
 * eventually-consistent counter would let a guest run well past 5 scans by
 * firing them in parallel. The UPSERT below is a single atomic statement, so
 * concurrent scans cannot both read the same "used" value.
 */

import { capabilitiesFor, type Plan } from '../plans.js';

export interface QuotaState {
  used: number;
  limit: number;
  remaining: number;
  /** Epoch seconds at which the counter resets (next UTC midnight). */
  resetsAt: number;
}

/** UTC date key. Quota windows are calendar days, not rolling windows. */
export function utcDay(now: Date): string {
  return now.toISOString().slice(0, 10);
}

function nextUtcMidnight(now: Date): number {
  const next = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
  return Math.floor(next / 1000);
}

export function subjectKey(options: { userId: string | null; ip: string }): string {
  return options.userId === null ? `ip:${options.ip}` : `user:${options.userId}`;
}

/** Read the current window without consuming anything. */
export async function readQuota(
  db: D1Database,
  key: string,
  plan: Plan,
  now: Date,
): Promise<QuotaState> {
  const limit = capabilitiesFor(plan).scansPerDay;
  const row = await db
    .prepare('SELECT used FROM scan_quota WHERE subject_key = ?1 AND day = ?2')
    .bind(key, utcDay(now))
    .first<{ used: number }>();
  const used = row?.used ?? 0;
  return { used, limit, remaining: Math.max(0, limit - used), resetsAt: nextUtcMidnight(now) };
}

export interface QuotaConsumption extends QuotaState {
  /** False when the caller is over the limit and the scan must not run. */
  allowed: boolean;
}

/**
 * Atomically claim one scan. Increments first and rejects if the resulting count
 * exceeds the plan limit — the reverse order would leave a race open between the
 * read and the write.
 */
export async function consumeQuota(
  db: D1Database,
  key: string,
  plan: Plan,
  now: Date,
): Promise<QuotaConsumption> {
  const limit = capabilitiesFor(plan).scansPerDay;
  const day = utcDay(now);

  const row = await db
    .prepare(
      `INSERT INTO scan_quota (subject_key, day, used) VALUES (?1, ?2, 1)
       ON CONFLICT (subject_key, day) DO UPDATE SET used = used + 1
       RETURNING used`,
    )
    .bind(key, day)
    .first<{ used: number }>();

  const used = row?.used ?? limit + 1;
  const allowed = used <= limit;
  return {
    allowed,
    used,
    limit,
    remaining: Math.max(0, limit - used),
    resetsAt: nextUtcMidnight(now),
  };
}

/**
 * Hand a claimed scan back when the scan itself could not run (target
 * unreachable is a *result*, not a failure — this is for internal errors only).
 */
export async function refundQuota(db: D1Database, key: string, now: Date): Promise<void> {
  await db
    .prepare('UPDATE scan_quota SET used = MAX(0, used - 1) WHERE subject_key = ?1 AND day = ?2')
    .bind(key, utcDay(now))
    .run();
}
