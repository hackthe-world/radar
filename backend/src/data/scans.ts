/**
 * Scan persistence.
 *
 * The stored `report_json` is always the complete report. Expiry is enforced on
 * read against `expires_at`, and expired rows are reported as gone rather than
 * silently 404ing — a user who bookmarked a link deserves to know why it stopped
 * working.
 */

import { capabilitiesFor, type Plan } from '../plans.js';
import type { ScanReport } from '../scanner/types.js';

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
      `INSERT INTO scans (id, user_id, target_host, target_url, score, grade, engine_version, report_json, created_at, expires_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)`,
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
      `SELECT id, target_host, score, grade, created_at, expires_at
       FROM scans
       WHERE user_id = ?1 AND (expires_at IS NULL OR expires_at > ?2)
       ORDER BY created_at DESC
       LIMIT ?3`,
    )
    .bind(userId, now, limit)
    .all<{ id: string; target_host: string; score: number; grade: string; created_at: number; expires_at: number | null }>();

  return results.map((row) => ({
    id: row.id,
    targetHost: row.target_host,
    score: row.score,
    grade: row.grade,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
  }));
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
