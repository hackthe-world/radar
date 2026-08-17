/**
 * What an operator gets, and — mostly — who does not get it.
 *
 * Two predicates decide every operator privilege: `skipsDailyLimit` for the
 * unmetered scan path and `effectivePlan` for what a caller may see and keep.
 * Both are pure, so they can be asked without a database, a Clerk session or a
 * running Worker.
 *
 * The cases that matter here are the ones where they must say **no**: a
 * misconfigured deploy, a stranger, a guest, a near-miss token. Anything that
 * opens these paths to someone who is not the operator is the bug this file
 * exists to catch.
 */

import { describe, expect, it } from 'vitest';

import { effectivePlan, type Actor } from '../../backend/src/auth.js';
import type { Env } from '../../backend/src/env.js';
import { capabilitiesFor } from '../../backend/src/plans.js';
import { skipsDailyLimit } from '../../backend/src/routes/scan.js';

const OPERATOR = 'user_3HQ63ghjmAWa30EYuWCQyrWgilg';

function buildEnv(overrides: Partial<Env> = {}): Env {
  return {
    DB: {} as D1Database,
    ASSETS: {} as Fetcher,
    ENVIRONMENT: 'development',
    PUBLIC_BASE_URL: 'https://radar.hackthe.world',
    REQUIRE_TURNSTILE: 'false',
    ...overrides,
  } as Env;
}

function signedIn(clerkUserId: string): Actor {
  return {
    user: { id: 'radar_1', clerkUserId, email: null, name: null, plan: 'free', createdAt: 0, lastSeenAt: null },
    plan: 'free',
    clerkSessionId: 'sess_1',
    justCreated: false,
  };
}

const GUEST: Actor = { user: null, plan: 'guest', clerkSessionId: null, justCreated: false };

function request(headers: Record<string, string> = {}): Request {
  return new Request('https://radar.hackthe.world/api/scan', { method: 'POST', headers });
}

describe('skipsDailyLimit — operator identity', () => {
  it('lets a configured operator scan without spending quota', () => {
    const env = buildEnv({ ADMIN_CLERK_USER_IDS: OPERATOR });
    expect(skipsDailyLimit(env, signedIn(OPERATOR), request())).toBe(true);
  });

  it('meters every signed-in user who is not on the list', () => {
    const env = buildEnv({ ADMIN_CLERK_USER_IDS: OPERATOR });
    expect(skipsDailyLimit(env, signedIn('user_stranger'), request())).toBe(false);
  });

  it('meters guests, who have no identity to match', () => {
    const env = buildEnv({ ADMIN_CLERK_USER_IDS: OPERATOR });
    expect(skipsDailyLimit(env, GUEST, request())).toBe(false);
  });

  it('meters everyone when the operator list is missing or blank', () => {
    // A deploy that loses this var must meter the operator, not free the world.
    for (const value of [undefined, '', '   ', ',', ' , , ']) {
      const env = buildEnv(value === undefined ? {} : { ADMIN_CLERK_USER_IDS: value });
      expect(skipsDailyLimit(env, signedIn(OPERATOR), request())).toBe(false);
    }
  });

  it('reads a comma-separated list and does not match on prefix', () => {
    const env = buildEnv({ ADMIN_CLERK_USER_IDS: `${OPERATOR}, user_second ` });
    expect(skipsDailyLimit(env, signedIn(OPERATOR), request())).toBe(true);
    expect(skipsDailyLimit(env, signedIn('user_second'), request())).toBe(true);
    // `user_secondary` starts with a configured id. It is still a stranger.
    expect(skipsDailyLimit(env, signedIn('user_secondary'), request())).toBe(false);
  });
});

describe('skipsDailyLimit — bypass token', () => {
  const HEADER = 'X-Radar-Quota-Bypass';

  it('accepts the exact token', () => {
    const env = buildEnv({ QUOTA_BYPASS_TOKEN: 'let-me-in' });
    expect(skipsDailyLimit(env, GUEST, request({ [HEADER]: 'let-me-in' }))).toBe(true);
  });

  it('refuses a wrong token of the same length', () => {
    const env = buildEnv({ QUOTA_BYPASS_TOKEN: 'let-me-in' });
    expect(skipsDailyLimit(env, GUEST, request({ [HEADER]: 'let-me-ix' }))).toBe(false);
  });

  it('refuses a prefix of the token', () => {
    const env = buildEnv({ QUOTA_BYPASS_TOKEN: 'let-me-in' });
    expect(skipsDailyLimit(env, GUEST, request({ [HEADER]: 'let-me-i' }))).toBe(false);
  });

  it('is inert when the secret is unset — deleting it is how you turn it off', () => {
    expect(skipsDailyLimit(buildEnv(), GUEST, request({ [HEADER]: 'anything' }))).toBe(false);
    expect(skipsDailyLimit(buildEnv({ QUOTA_BYPASS_TOKEN: '' }), GUEST, request({ [HEADER]: '' }))).toBe(false);
  });

  it('refuses a request that presents no header at all', () => {
    const env = buildEnv({ QUOTA_BYPASS_TOKEN: 'let-me-in' });
    expect(skipsDailyLimit(env, GUEST, request())).toBe(false);
  });
});

describe('skipsDailyLimit — the two paths are independent', () => {
  it('frees the operator with no header and no bypass secret configured', () => {
    const env = buildEnv({ ADMIN_CLERK_USER_IDS: OPERATOR });
    expect(env.QUOTA_BYPASS_TOKEN).toBeUndefined();
    expect(skipsDailyLimit(env, signedIn(OPERATOR), request())).toBe(true);
  });

  it('does not let a bad header revoke an operator', () => {
    const env = buildEnv({ ADMIN_CLERK_USER_IDS: OPERATOR, QUOTA_BYPASS_TOKEN: 'let-me-in' });
    expect(skipsDailyLimit(env, signedIn(OPERATOR), request({ 'X-Radar-Quota-Bypass': 'wrong' }))).toBe(true);
  });
});

describe('effectivePlan — served at, not held', () => {
  it('serves an operator at the top tier', () => {
    const env = buildEnv({ ADMIN_CLERK_USER_IDS: OPERATOR });
    expect(effectivePlan(env, signedIn(OPERATOR))).toBe('team');
  });

  it('leaves everyone else on the plan they hold', () => {
    const env = buildEnv({ ADMIN_CLERK_USER_IDS: OPERATOR });
    expect(effectivePlan(env, signedIn('user_stranger'))).toBe('free');
    expect(effectivePlan(env, GUEST)).toBe('guest');
  });

  it('does not promote anyone when the operator list is empty', () => {
    expect(effectivePlan(buildEnv(), signedIn(OPERATOR))).toBe('free');
  });

  it('leaves the held plan untouched — analytics still see the real one', () => {
    const env = buildEnv({ ADMIN_CLERK_USER_IDS: OPERATOR });
    const actor = signedIn(OPERATOR);
    effectivePlan(env, actor);
    expect(actor.plan).toBe('free');
  });

  it('buys the operator unlimited history and the top tier of every capability', () => {
    // `scanHistory: null` is what "unlimited scan history" actually means
    // downstream — it stops the list being truncated. Reports no longer expire
    // on any plan, so there is nothing left for retention to buy; what an
    // operator gains is the ability to expire one on purpose.
    const served = capabilitiesFor(effectivePlan(buildEnv({ ADMIN_CLERK_USER_IDS: OPERATOR }), signedIn(OPERATOR)));
    expect(served.scanHistory).toBeNull();
    expect(served.temporaryLinks).toBe(true);
    expect(served.detailedEvidence).toBe(true);
  });
});
