/**
 * Saved websites. The cap is enforced here, inside the same call that inserts,
 * so the check cannot drift away from the write.
 */

import { ApiError } from '../lib/errors.js';
import { generateId } from '../lib/crypto.js';
import { capabilitiesFor, type Plan } from '../plans.js';

export interface SavedSite {
  id: string;
  host: string;
  label: string | null;
  createdAt: number;
}

export async function listSavedSites(db: D1Database, userId: string): Promise<SavedSite[]> {
  const { results } = await db
    .prepare('SELECT id, host, label, created_at FROM saved_sites WHERE user_id = ?1 ORDER BY created_at DESC')
    .bind(userId)
    .all<{ id: string; host: string; label: string | null; created_at: number }>();
  return results.map((row) => ({ id: row.id, host: row.host, label: row.label, createdAt: row.created_at }));
}

export async function addSavedSite(
  db: D1Database,
  options: { userId: string; plan: Plan; host: string; label: string | null; now: number },
): Promise<SavedSite> {
  const cap = capabilitiesFor(options.plan).savedSites;
  if (cap === 0) {
    throw new ApiError('plan_required', 'Saving websites needs a free account or better.');
  }

  const countRow = await db
    .prepare('SELECT COUNT(*) AS total FROM saved_sites WHERE user_id = ?1')
    .bind(options.userId)
    .first<{ total: number }>();
  if ((countRow?.total ?? 0) >= cap) {
    throw new ApiError('limit_reached', `Your plan can save ${cap} website${cap === 1 ? '' : 's'}. Remove one or upgrade to save more.`, {
      details: { limit: cap },
    });
  }

  const id = generateId(12);
  try {
    await db
      .prepare('INSERT INTO saved_sites (id, user_id, host, label, created_at) VALUES (?1, ?2, ?3, ?4, ?5)')
      .bind(id, options.userId, options.host, options.label, options.now)
      .run();
  } catch (cause) {
    // The only unique constraint on this table is (user_id, host).
    if (String(cause).includes('UNIQUE')) {
      throw new ApiError('limit_reached', 'That website is already saved.', { internal: cause });
    }
    throw cause;
  }

  return { id, host: options.host, label: options.label, createdAt: options.now };
}

/** Returns false when the row did not exist or belongs to someone else. */
export async function removeSavedSite(db: D1Database, userId: string, id: string): Promise<boolean> {
  const result = await db.prepare('DELETE FROM saved_sites WHERE id = ?1 AND user_id = ?2').bind(id, userId).run();
  return (result.meta.changes ?? 0) > 0;
}
