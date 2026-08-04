/**
 * Plus early-access reservations.
 *
 * This is a waiting list, not a subscription. It exists so the Plus feature set
 * is validated by real demand before any of it is built — see
 * docs/DECISIONS/0004-plus-launches-as-early-access.md.
 */

import { generateId } from '../lib/crypto.js';

export const CUSTOMER_TYPES = ['individual', 'freelancer', 'agency', 'startup', 'enterprise', 'other'] as const;
export type CustomerType = (typeof CUSTOMER_TYPES)[number];

export interface ReservationInput {
  email: string;
  domain: string | null;
  intendedUse: string | null;
  customerType: CustomerType;
  mostWantedFeature: string | null;
  userId: string | null;
}

export interface ReservationResult {
  id: string;
  /** Position in the queue, 1-based. Drives the "first 25 users" onboarding limit. */
  position: number;
  /** True when this email had already reserved a place. */
  alreadyReserved: boolean;
}

export async function reservePlusAccess(
  db: D1Database,
  input: ReservationInput,
  now: number,
): Promise<ReservationResult> {
  const id = generateId(12);
  const inserted = await db
    .prepare(
      `INSERT INTO plus_reservations (id, email, domain, intended_use, customer_type, most_wanted_feature, user_id, created_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
       ON CONFLICT (email) DO NOTHING`,
    )
    .bind(id, input.email, input.domain, input.intendedUse, input.customerType, input.mostWantedFeature, input.userId, now)
    .run();

  if (inserted.meta.changes === 0) {
    // Another request may have inserted this email first. The conflict-safe
    // insert makes that race an ordinary repeat reservation.
    const existing = await db
      .prepare('SELECT id, created_at FROM plus_reservations WHERE email = ?1')
      .bind(input.email)
      .first<{ id: string; created_at: number }>();
    if (existing === null) throw new Error('reservation conflict did not leave a row');

    // Re-submitting updates the answers but keeps the original place in line.
    await db
      .prepare(
        `UPDATE plus_reservations
         SET domain = ?2, intended_use = ?3, customer_type = ?4, most_wanted_feature = ?5, user_id = COALESCE(?6, user_id)
         WHERE id = ?1`,
      )
      .bind(existing.id, input.domain, input.intendedUse, input.customerType, input.mostWantedFeature, input.userId)
      .run();
    return {
      id: existing.id,
      position: await positionOf(db, existing.created_at, existing.id),
      alreadyReserved: true,
    };
  }

  return { id, position: await positionOf(db, now, id), alreadyReserved: false };
}

/**
 * Rank by creation time, breaking ties on id so the number is stable across
 * calls even when two reservations land in the same second.
 */
async function positionOf(db: D1Database, createdAt: number, id: string): Promise<number> {
  const row = await db
    .prepare(
      `SELECT COUNT(*) AS ahead FROM plus_reservations
       WHERE created_at < ?1 OR (created_at = ?1 AND id <= ?2)`,
    )
    .bind(createdAt, id)
    .first<{ ahead: number }>();
  return row?.ahead ?? 1;
}

export async function countReservations(db: D1Database): Promise<number> {
  const row = await db.prepare('SELECT COUNT(*) AS total FROM plus_reservations').first<{ total: number }>();
  return row?.total ?? 0;
}
