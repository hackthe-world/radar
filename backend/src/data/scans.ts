/**
 * Scan persistence.
 *
 * The stored `report_json` is always the complete report. Expiry is enforced on
 * read against `expires_at`, and expired rows are reported as gone rather than
 * silently 404ing — a user who bookmarked a link deserves to know why it stopped
 * working.
 */

import { capabilitiesFor, type Plan } from '../plans.js';
import { SCORE_SCALE } from '../scanner/scoring.js';
import type { Grade, ScanOutcome, ScanReport } from '../scanner/types.js';

export interface StoredScan {
  id: string;
  userId: string | null;
  targetHost: string;
  targetUrl: string;
  score: number;
  grade: string;
  engineVersion: string;
  report: ScanReport;
  createdAt: number;
  expiresAt: number | null;
}

export interface ScanListItem {
  id: string;
  targetHost: string;
  score: number;
  grade: string;
  createdAt: number;
  expiresAt: number | null;
  /** `unscannable` rows carry a score, but it describes a bot wall. Do not show it. */
  outcome: ScanOutcome;
}

/** Expiry for a report created now under `plan`. `null` = permanent. */
export function expiryFor(plan: Plan, now: number): number | null {
  const ttlHours = capabilitiesFor(plan).reportTtlHours;
  return ttlHours === null ? null : now + ttlHours * 3600;
}

export async function insertScan(
  db: D1Database,
  options: { report: ScanReport; userId: string | null; plan: Plan; now: number },
): Promise<StoredScan> {
  const { report, userId, plan, now } = options;
  const expiresAt = expiryFor(plan, now);

  await db
    .prepare(
      `INSERT INTO scans (id, user_id, target_host, target_url, score, grade, engine_version, report_json, created_at, expires_at, outcome)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)`,
    )
    .bind(
      report.id,
      userId,
      report.target.host,
      report.target.url,
      report.score.total,
      report.score.grade,
      report.engineVersion,
      JSON.stringify(report),
      now,
      expiresAt,
      report.outcome,
    )
    .run();

  return {
    id: report.id,
    userId,
    targetHost: report.target.host,
    targetUrl: report.target.url,
    score: report.score.total,
    grade: report.score.grade,
    engineVersion: report.engineVersion,
    report,
    createdAt: now,
    expiresAt,
  };
}

export type ScanLookup =
  | { outcome: 'found'; scan: StoredScan }
  | { outcome: 'expired'; expiredAt: number }
  | { outcome: 'missing' };

export async function findScan(db: D1Database, id: string, now: number): Promise<ScanLookup> {
  const row = await db
    .prepare(
      `SELECT id, user_id, target_host, target_url, score, grade, engine_version, report_json, created_at, expires_at
       FROM scans WHERE id = ?1`,
    )
    .bind(id)
    .first<{
      id: string;
      user_id: string | null;
      target_host: string;
      target_url: string;
      score: number;
      grade: string;
      engine_version: string;
      report_json: string;
      created_at: number;
      expires_at: number | null;
    }>();

  if (row === null) return { outcome: 'missing' };
  if (row.expires_at !== null && row.expires_at <= now) {
    return { outcome: 'expired', expiredAt: row.expires_at };
  }

  let report: ScanReport;
  try {
    report = JSON.parse(row.report_json) as ScanReport;
  } catch (cause) {
    // A row we cannot parse is a bug, not a user error. Surface it loudly.
    throw new Error(`scan ${id} has unparseable report_json`, { cause });
  }
  // The denominator is a property of the scoring scale, not of this scan, but
  // report_json froze whatever the scale was on the day it was written. Rows
  // stored before Radar moved to /100 still say max: 105, so normalise on read —
  // otherwise an old report renders 105/105 next to a new one at 105/100 and the
  // product looks like it cannot count. Points and findings are untouched.
  report.score.max = SCORE_SCALE;

  return {
    outcome: 'found',
    scan: {
      id: row.id,
      userId: row.user_id,
      targetHost: row.target_host,
      targetUrl: row.target_url,
      score: row.score,
      grade: row.grade,
      engineVersion: row.engine_version,
      report,
      createdAt: row.created_at,
      expiresAt: row.expires_at,
    },
  };
}

export async function listScansForUser(
  db: D1Database,
  userId: string,
  limit: number,
  now: number,
): Promise<ScanListItem[]> {
  const { results } = await db
    .prepare(
      `SELECT id, target_host, score, grade, created_at, expires_at, outcome
       FROM scans
       WHERE user_id = ?1 AND (expires_at IS NULL OR expires_at > ?2)
       ORDER BY created_at DESC
       LIMIT ?3`,
    )
    .bind(userId, now, limit)
    .all<{
      id: string;
      target_host: string;
      score: number;
      grade: string;
      created_at: number;
      expires_at: number | null;
      outcome: string;
    }>();

  return results.map((row) => ({
    id: row.id,
    targetHost: row.target_host,
    score: row.score,
    grade: row.grade,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    outcome: row.outcome === 'unscannable' ? 'unscannable' : 'graded',
  }));
}

// --- Public grade distribution ---------------------------------------------

/** Best to worst. The order the ladder is read in, so the order it is returned. */
export const GRADE_ORDER: readonly Grade[] = ['S+', 'S', 'A', 'B', 'C', 'D', 'F'];

export interface GradeBand {
  grade: Grade;
  /** Distinct websites whose most recent scan landed on this grade. */
  sites: number;
  /** Share of all graded websites, 0–1. Zero when nothing has been scanned. */
  share: number;
}

export interface GradeDistribution {
  sites: number;
  bands: GradeBand[];
}

/**
 * Shape raw `grade → count` rows into the full ladder.
 *
 * Every grade is present even at zero, because the shape of the ladder *is* the
 * finding: a chart that silently omits S+ reads as "nobody can get one" only if
 * you already knew the band existed. Pure, so `tests/unit/public-stats.test.ts`
 * can hold the arithmetic without a database.
 *
 * Unknown grades are dropped rather than shown. The only way one appears is a
 * row written by an engine version that graded differently, and inventing a
 * band for it would put a value nobody can interpret on a public page.
 */
export function shapeGradeDistribution(rows: ReadonlyArray<{ grade: string; total: number }>): GradeDistribution {
  const counts = new Map<string, number>();
  for (const row of rows) {
    if (!GRADE_ORDER.includes(row.grade as Grade)) continue;
    const total = Number.isFinite(row.total) ? Math.max(0, Math.trunc(row.total)) : 0;
    counts.set(row.grade, (counts.get(row.grade) ?? 0) + total);
  }

  const sites = [...counts.values()].reduce((sum, total) => sum + total, 0);

  return {
    sites,
    bands: GRADE_ORDER.map((grade) => {
      const count = counts.get(grade) ?? 0;
      return { grade, sites: count, share: sites === 0 ? 0 : count / sites };
    }),
  };
}

/**
 * How many distinct websites sit on each grade.
 *
 * Counted per **website**, not per scan, and from each website's most recent
 * scan. Counting scans would let one person rescanning the same domain twenty
 * times move a public number, and a domain that was fixed between scans would
 * be counted on both the old grade and the new one — so the page would answer a
 * question nobody asked.
 *
 * Reads `scans` directly rather than the analytics tables: `events` deliberately
 * never records a scanned host (see migration 0003), so it cannot answer "how
 * many *sites*". Nothing identifying leaves this function — the host is the
 * grouping key and only the count comes back.
 */
export async function readGradeDistribution(db: D1Database): Promise<GradeDistribution> {
  const { results } = await db
    .prepare(
      // The outcome filter sits *inside* the window, before ROW_NUMBER runs, so
      // a host whose latest scan hit a bot wall falls back to its most recent
      // real grade rather than dropping off the ladder entirely.
      `SELECT grade, COUNT(*) AS total FROM (
         SELECT grade, ROW_NUMBER() OVER (PARTITION BY target_host ORDER BY created_at DESC, rowid DESC) AS recency
           FROM scans
          WHERE outcome = 'graded'
       ) WHERE recency = 1
       GROUP BY grade`,
    )
    .all<{ grade: string; total: number }>();

  return shapeGradeDistribution(results);
}

/**
 * Attach guest scans run in this browser session to the account that just signed
 * in. Without this, signing in right after a scan loses the report.
 */
export async function claimScansForUser(db: D1Database, scanIds: string[], userId: string): Promise<number> {
  if (scanIds.length === 0) return 0;
  const placeholders = scanIds.map((_, index) => `?${index + 2}`).join(', ');
  const result = await db
    .prepare(`UPDATE scans SET user_id = ?1 WHERE user_id IS NULL AND id IN (${placeholders})`)
    .bind(userId, ...scanIds)
    .run();
  return result.meta.changes ?? 0;
}
