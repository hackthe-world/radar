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

/**
 * Is this caller an operator?
 *
 * Membership is a comma-separated list of **Clerk user ids** in the
 * `ADMIN_CLERK_USER_IDS` var. Not a bearer token, because a token in a var is a
 * password that gets pasted into a terminal and lives in shell history; not the
 * `plan` column, because 'team' is a product tier that will one day belong to a
 * customer. The Clerk id is stable, is already the identity everywhere else in
 * Radar, and revoking access is deleting eleven characters from wrangler.toml.
 *
 * An empty list means nobody, including during a misconfigured deploy. Failing
 * closed is the only sane default for a predicate that opens both the operator
 * dashboard and the unmetered scan path.
 *
 * This lives in `auth.ts` rather than beside its first caller because it is a
 * question about identity, and it is now asked by two unrelated routes.
 */
export function isAdmin(env: Env, actor: Actor): boolean {
  const configured = (env.ADMIN_CLERK_USER_IDS ?? '')
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);

  if (configured.length === 0) return false;
  if (actor.user === null) return false;
  return configured.includes(actor.user.clerkUserId);
}

/**
 * The plan an actor is *served at*, which is not always the plan they hold.
 *
 * An operator is served at the top tier: unlimited scan history, reports that
 * never expire, and unredacted evidence. That is not a gift, it is the job —
 * you cannot tell whether a scoring change was an improvement while the tool
 * hides half the evidence from you and deletes last week's results.
 *
 * `actor.plan` remains the *held* plan and is what analytics record, so an
 * operator still appears in the funnel as whatever they actually signed up as.
 * Read this when deciding what a caller may see; read `actor.plan` when
 * describing who they are.
 *
 * Returning an existing tier rather than inventing an `operator` plan is
 * deliberate: `plans.ts` stays the single source of truth for capabilities, and
 * nothing here can drift away from it.
 */
export function effectivePlan(env: Env, actor: Actor): Plan {
  return isAdmin(env, actor) ? 'team' : actor.plan;
}
