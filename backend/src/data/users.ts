/**
 * `users` access. Every query lives here; routes never write SQL.
 *
 * A row is the Radar-side projection of a WorkOS identity. `workos_user_id` is
 * the join key — email is a cached display value and must never be used to
 * decide who someone is.
 */

import { generateId } from '../lib/crypto.js';
import type { WorkOsUser } from '../lib/workos.js';
import { accountPlanOrFree, type AccountPlan } from '../plans.js';

export interface UserRow {
  id: string;
  workosUserId: string;
  email: string;
  name: string | null;
  plan: AccountPlan;
  createdAt: number;
  lastLoginAt: number | null;
}

interface RawUser {
  id: string;
  workos_user_id: string;
  email: string;
  name: string | null;
  plan: string;
  created_at: number;
  last_login_at: number | null;
}

const SELECT_COLUMNS = 'id, workos_user_id, email, name, plan, created_at, last_login_at';

function toUser(row: RawUser): UserRow {
  return {
    id: row.id,
    workosUserId: row.workos_user_id,
    email: row.email,
    name: row.name,
    plan: accountPlanOrFree(row.plan),
    createdAt: row.created_at,
    lastLoginAt: row.last_login_at,
  };
}

export async function findUserById(db: D1Database, id: string): Promise<UserRow | null> {
  const row = await db.prepare(`SELECT ${SELECT_COLUMNS} FROM users WHERE id = ?1`).bind(id).first<RawUser>();
  return row === null ? null : toUser(row);
}

export async function findUserByWorkOsId(db: D1Database, workosUserId: string): Promise<UserRow | null> {
  const row = await db
    .prepare(`SELECT ${SELECT_COLUMNS} FROM users WHERE workos_user_id = ?1`)
    .bind(workosUserId)
    .first<RawUser>();
  return row === null ? null : toUser(row);
}

/**
 * Create or refresh the local row for a WorkOS identity.
 *
 * Called on every successful sign-in, so email and name changes made in WorkOS
 * propagate without a separate sync job. The plan is never touched here —
 * that is Radar's own state and WorkOS has no opinion on it.
 */
export async function upsertUserFromWorkOs(
  db: D1Database,
  workosUser: WorkOsUser,
  now: number,
): Promise<UserRow> {
  const existing = await findUserByWorkOsId(db, workosUser.id);

  if (existing !== null) {
    if (existing.email !== workosUser.email || existing.name !== workosUser.name) {
      await db
        .prepare('UPDATE users SET email = ?2, name = ?3 WHERE id = ?1')
        .bind(existing.id, workosUser.email, workosUser.name)
        .run();
    }
    return { ...existing, email: workosUser.email, name: workosUser.name };
  }

  const id = generateId(16);
  await db
    .prepare(
      `INSERT INTO users (id, workos_user_id, email, name, plan, created_at)
       VALUES (?1, ?2, ?3, ?4, 'free', ?5)
       ON CONFLICT (workos_user_id) DO NOTHING`,
    )
    .bind(id, workosUser.id, workosUser.email, workosUser.name, now)
    .run();

  // ON CONFLICT means a concurrent callback may have won the race; re-read
  // rather than assume the insert applied.
  const user = await findUserByWorkOsId(db, workosUser.id);
  if (user === null) {
    throw new Error(`user row for WorkOS id ${workosUser.id} missing immediately after insert`);
  }
  return user;
}

export async function recordLogin(db: D1Database, userId: string, now: number): Promise<void> {
  await db.prepare('UPDATE users SET last_login_at = ?2 WHERE id = ?1').bind(userId, now).run();
}
