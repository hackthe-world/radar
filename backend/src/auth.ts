/**
 * Request-time identity.
 *
 * `resolveActor` is the only way a route learns who is asking. A route that
 * needs a signed-in user calls `requireUser`, which turns the absence of one
 * into a 401 rather than leaving it to each handler to remember.
 *
 * Clerk owns the session. Radar verifies it on every request and holds no
 * session state of its own.
 */

import { upsertUserFromClerk, type UserRow } from './data/users.js';
import type { Env } from './env.js';
import { readCookie, CLERK_SESSION_COOKIE } from './lib/cookies.js';
import { clerkConfig, verifySessionToken } from './lib/clerk.js';
import { ApiError, unauthorized } from './lib/errors.js';
import type { Plan } from './plans.js';

export interface Actor {
  /** The signed-in account, or null for a guest. */
  user: UserRow | null;
  /** Effective plan: the account's plan, or 'guest'. */
  plan: Plan;
  /** Clerk session id, when the token carried one. */
  clerkSessionId: string | null;
  /**
   * True on the single request that created this Radar account.
   *
   * Clerk owns registration, so there is no sign-up endpoint of Radar's own to
   * instrument. This flag is the only moment a new account is observable, and
   * `index.ts` turns it into exactly one `signin_completed` event.
   */
  justCreated: boolean;
}

export const GUEST_ACTOR: Actor = { user: null, plan: 'guest', clerkSessionId: null, justCreated: false };

/**
 * Pull the Clerk session token off a request.
 *
 * Two sources, in order: the `Authorization: Bearer` header (what Clerk's
 * `getToken()` produces for explicit API calls) and the `__session` cookie
 * (what ClerkJS sets automatically on the same origin).
 */
function readSessionToken(request: Request): string | null {
  const authorization = request.headers.get('Authorization');
  if (authorization !== null && authorization.startsWith('Bearer ')) {
    const token = authorization.slice('Bearer '.length).trim();
    if (token !== '') return token;
  }
  const cookie = readCookie(request, CLERK_SESSION_COOKIE);
  return cookie !== null && cookie !== '' ? cookie : null;
}

/**
 * Identify the caller.
 *
 * A token that is expired, malformed or not ours is treated as no token at all
 * — the request continues as a guest rather than erroring. A stale tab should
 * still be able to run a public scan instead of hitting a 401 on something that
 * never needed auth.
 *
 * A genuine outage (Clerk unreachable while fetching JWKS) is different: that
 * throws, because silently downgrading a paying user to guest limits would be
 * worse than a clear error.
 */
export async function resolveActor(request: Request, env: Env, now: Date): Promise<Actor> {
  const token = readSessionToken(request);
  if (token === null) return GUEST_ACTOR;

  const config = clerkConfig(env);

  let session;
  try {
    session = await verifySessionToken(config, token, now.getTime());
  } catch (thrown) {
    if (thrown instanceof ApiError && thrown.code === 'unauthorized') return GUEST_ACTOR;
    throw thrown;
  }

  const { user, created } = await upsertUserFromClerk(env, session.userId, Math.floor(now.getTime() / 1000));
  return { user, plan: user.plan, clerkSessionId: session.sessionId, justCreated: created };
}

export function requireUser(actor: Actor): UserRow {
  if (actor.user === null) throw unauthorized();
  return actor.user;
}
