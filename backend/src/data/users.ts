/**
 * `users` access. Every query lives here; routes never write SQL.
 *
 * A row is the Radar-side projection of a Clerk identity. `clerk_user_id` is
 * the join key — email is a cached display value and must never be used to
 * decide who someone is.
 */

import type { Env } from '../env.js';
import { generateId } from '../lib/crypto.js';
import { clerkConfig, fetchUserProfile } from '../lib/clerk.js';
import { accountPlanOrFree, type AccountPlan } from '../plans.js';

/** Refresh the cached Clerk profile at most this often. */
const PROFILE_REFRESH_SECONDS = 24 * 60 * 60;

export interface UserRow {
  id: string;
  clerkUserId: string;
  email: string | null;
  name: string | null;
  plan: AccountPlan;
  createdAt: number;
  lastSeenAt: number | null;
}

interface RawUser {
  id: string;
  clerk_user_id: string;
  email: string | null;
  name: string | null;
  plan: string;
  created_at: number;
  last_seen_at: number | null;
}

const SELECT_COLUMNS = 'id, clerk_user_id, email, name, plan, created_at, last_seen_at';

function toUser(row: RawUser): UserRow {
  return {
    id: row.id,
    clerkUserId: row.clerk_user_id,
    email: row.email,
    name: row.name,
    plan: accountPlanOrFree(row.plan),
    createdAt: row.created_at,
    lastSeenAt: row.last_seen_at,
  };
}

export async function findUserById(db: D1Database, id: string): Promise<UserRow | null> {
  const row = await db.prepare(`SELECT ${SELECT_COLUMNS} FROM users WHERE id = ?1`).bind(id).first<RawUser>();
  return row === null ? null : toUser(row);
}

export async function findUserByClerkId(db: D1Database, clerkUserId: string): Promise<UserRow | null> {
  const row = await db
    .prepare(`SELECT ${SELECT_COLUMNS} FROM users WHERE clerk_user_id = ?1`)
    .bind(clerkUserId)
    .first<RawUser>();
  return row === null ? null : toUser(row);
}

/**
 * Return the Radar account for a Clerk identity, creating it on first sight.
 *
 * The session token carries no email, so the profile is fetched from Clerk's
 * Backend API when the row is created and at most once a day after that. The
 * steady state — a signed-in user making requests — costs one indexed D1 read
 * and no network call.
 */
export interface UpsertResult {
  user: UserRow;
  /**
   * True on the one request where the Radar account came into existence.
   *
   * This is the only place a sign-up is observable. Clerk owns the session, so
   * there is no "register" endpoint to instrument, and `/api/me` cannot tell a
   * new account from an old one. Whoever calls this is holding the single
   * moment where `signin_completed` is a fact rather than a guess.
   */
  created: boolean;
}

export async function upsertUserFromClerk(env: Env, clerkUserId: string, now: number): Promise<UpsertResult> {
  const existing = await findUserByClerkId(env.DB, clerkUserId);

  if (existing !== null) {
    const stale = existing.lastSeenAt === null || now - existing.lastSeenAt > PROFILE_REFRESH_SECONDS;
    if (!stale) return { user: existing, created: false };

    const profile = await fetchUserProfile(clerkConfig(env), clerkUserId);
    // A failed lookup returns nulls; keep whatever is already cached rather
    // than overwriting a good email with nothing.
    const email = profile.email ?? existing.email;
    const name = profile.name ?? existing.name;

    await env.DB.prepare('UPDATE users SET email = ?2, name = ?3, last_seen_at = ?4 WHERE id = ?1')
      .bind(existing.id, email, name, now)
      .run();
    return { user: { ...existing, email, name, lastSeenAt: now }, created: false };
  }

  const profile = await fetchUserProfile(clerkConfig(env), clerkUserId);
  const id = generateId(16);

  const insert = await env.DB.prepare(
    `INSERT INTO users (id, clerk_user_id, email, name, plan, created_at, last_seen_at)
     VALUES (?1, ?2, ?3, ?4, 'free', ?5, ?5)
     ON CONFLICT (clerk_user_id) DO NOTHING`,
  )
    .bind(id, clerkUserId, profile.email, profile.name, now)
    .run();

  // ON CONFLICT means a concurrent request may have won the race; re-read
  // rather than assume the insert applied.
  const user = await findUserByClerkId(env.DB, clerkUserId);
  if (user === null) {
    throw new Error(`user row for Clerk id ${clerkUserId} missing immediately after insert`);
  }
  // `changes` distinguishes the request that created the row from the one that
  // lost the race to it. Both return the same user; only one is a sign-up.
  return { user, created: (insert.meta?.changes ?? 0) > 0 };
}
