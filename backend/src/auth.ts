/**
 * Request-time identity.
 *
 * `resolveActor` is the only way a route learns who is asking. A route that
 * needs a signed-in user calls `requireUser`, which turns the absence of one
 * into a 401 rather than leaving it to each handler to remember.
 */

import { findSession } from './data/sessions.js';
import { findUserById, type UserRow } from './data/users.js';
import type { Env } from './env.js';
import { readCookie, SESSION_COOKIE } from './lib/cookies.js';
import { ApiError, unauthorized } from './lib/errors.js';
import type { Plan } from './plans.js';

export interface Actor {
  /** The signed-in account, or null for a guest. */
  user: UserRow | null;
  /** Effective plan: the account's plan, or 'guest'. */
  plan: Plan;
  /** Raw session token, needed to sign out. */
  sessionToken: string | null;
}

export const GUEST_ACTOR: Actor = { user: null, plan: 'guest', sessionToken: null };

/** The signing secret, or a hard failure. Never falls back to a default value. */
export function sessionSecret(env: Env): string {
  const secret = env.SESSION_SECRET;
  if (secret === undefined || secret.length < 32) {
    throw new ApiError('internal_error', 'Sign-in is temporarily unavailable.', {
      internal: 'SESSION_SECRET is missing or shorter than 32 characters',
    });
  }
  return secret;
}

/**
 * Identify the caller. A cookie pointing at an expired or deleted session is
 * treated as no cookie at all — the request continues as a guest rather than
 * erroring, so a stale tab can still run a public scan.
 */
export async function resolveActor(request: Request, env: Env, now: number): Promise<Actor> {
  const token = readCookie(request, SESSION_COOKIE);
  if (token === null || token === '') return GUEST_ACTOR;

  const session = await findSession(env.DB, token, sessionSecret(env), now);
  if (session === null) return GUEST_ACTOR;

  const user = await findUserById(env.DB, session.userId);
  if (user === null) return GUEST_ACTOR;

  return { user, plan: user.plan, sessionToken: token };
}

export function requireUser(actor: Actor): UserRow {
  if (actor.user === null) throw unauthorized();
  return actor.user;
}
