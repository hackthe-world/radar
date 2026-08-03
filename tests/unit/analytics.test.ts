/**
 * Analytics: the boundary rules, and the one access decision.
 *
 * Three failures this file exists to prevent.
 *
 * 1. **A forged business metric.** `POST /api/events` is public and
 *    unauthenticated by necessity — a page view has to be reportable before
 *    anyone signs in. If it also accepted `plus_reserved`, the number the
 *    "should we keep building this?" decision leans on hardest would be a
 *    number anyone with curl could move.
 *
 * 2. **A scanned domain leaking into the analytics table.** Radar's whole
 *    promise is that a report is not published. The property allowlist is what
 *    keeps a hostname out of `events`, and an allowlist is only as good as the
 *    test that proves it drops what it does not name.
 *
 * 3. **The stats endpoint failing open.** An empty or missing
 *    `ADMIN_CLERK_USER_IDS` must mean nobody, not everybody. That is the whole
 *    difference between a misconfigured deploy and a public dump of every
 *    metric plus every reservation answer.
 */

import { describe, expect, it } from 'vitest';

import type { Actor } from '../../backend/src/auth.js';
import { GUEST_ACTOR } from '../../backend/src/auth.js';
import type { Env } from '../../backend/src/env.js';
import {
  CLIENT_EVENTS,
  EVENT_PROPERTIES,
  SERVER_EVENTS,
  isClientEvent,
  isKnownEvent,
  isSurface,
  referrerHost,
  sanitiseProps,
  visitorHash,
} from '../../backend/src/lib/analytics.js';
import { isAdmin } from '../../backend/src/routes/stats.js';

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

describe('event names', () => {
  it('never lets a client write a server-owned event', () => {
    // The split is the only thing standing between "seven people reserved a
    // place" and "seven requests claimed someone did".
    for (const name of SERVER_EVENTS) {
      expect(isClientEvent(name)).toBe(false);
      expect(isKnownEvent(name)).toBe(true);
    }
    for (const name of CLIENT_EVENTS) {
      expect(isClientEvent(name)).toBe(true);
    }
  });

  it('rejects an unknown name rather than storing it', () => {
    // An open schema does not fail loudly; it accumulates `sign_in_completed`
    // next to `signin_completed` and halves a metric nobody notices is halved.
    for (const name of ['pageview', 'scan_complete', 'signin_complete', '', 'DROP TABLE events', null, 42]) {
      expect(isKnownEvent(name)).toBe(false);
      expect(isClientEvent(name)).toBe(false);
    }
  });

  it('gives every declared event a property list', () => {
    for (const name of [...CLIENT_EVENTS, ...SERVER_EVENTS]) {
      expect(Array.isArray(EVENT_PROPERTIES[name])).toBe(true);
    }
  });

  it('never allows a property that could carry a scanned domain', () => {
    // The one rule in docs/INTENT/METRICS.md that is not a preference: the
    // scanned domain lives in `scans`, tied to a scan someone asked for. In an
    // analytics table it is a list of other people's infrastructure.
    const forbidden = ['host', 'domain', 'target', 'url', 'target_host', 'email', 'token'];
    for (const [name, properties] of Object.entries(EVENT_PROPERTIES)) {
      for (const property of properties) {
        expect(forbidden, `${name}.${property}`).not.toContain(property);
      }
    }
  });
});

describe('property sanitising', () => {
  it('keeps only the properties the event declares', () => {
    const props = sanitiseProps('scan_completed', {
      grade: 'B',
      score: 82,
      // Not declared. This is the exact shape of the mistake that would put a
      // customer's hostname in the analytics table.
      target_host: 'example.com',
      reachable: true,
    });
    expect(JSON.parse(props as string)).toEqual({ grade: 'B', score: 82, reachable: true });
  });

  it('returns null instead of an empty object', () => {
    expect(sanitiseProps('page_view', {})).toBeNull();
    expect(sanitiseProps('page_view', null)).toBeNull();
    expect(sanitiseProps('page_view', ['surface'])).toBeNull();
    expect(sanitiseProps('page_view', 'home')).toBeNull();
  });

  it('truncates long strings and drops control characters', () => {
    const props = sanitiseProps('report_shared', { method: `copy_link${'x'.repeat(200)}` });
    expect((JSON.parse(props as string).method as string).length).toBe(64);

    const control = ['copy', String.fromCharCode(9), '_link', String.fromCharCode(0)].join('');
    const injected = sanitiseProps('report_shared', { method: control });
    expect(JSON.parse(injected as string)).toEqual({ method: 'copy_link' });
  });

  it('drops values that are neither string, number nor boolean', () => {
    const props = sanitiseProps('scan_completed', { grade: { toString: () => 'B' }, score: Number.NaN, reachable: true });
    expect(JSON.parse(props as string)).toEqual({ reachable: true });
  });
});

describe('referrer handling', () => {
  it('keeps the host and discards everything else about the URL', () => {
    // A full referrer carries the query string of whatever page sent the
    // visitor — which is someone else's data, and occasionally their session.
    expect(referrerHost('https://news.ycombinator.com/item?id=1&token=secret', 'radar.hackthe.world')).toBe('news.ycombinator.com');
  });

  it('drops its own origin so internal navigation is not traffic', () => {
    expect(referrerHost('https://radar.hackthe.world/plus', 'radar.hackthe.world')).toBeNull();
    expect(referrerHost('https://RADAR.hackthe.world/', 'radar.hackthe.world')).toBeNull();
  });

  it('drops anything that is not a URL', () => {
    for (const value of ['', 'not a url', null, 42, `https://x.test/${'a'.repeat(4000)}`]) {
      expect(referrerHost(value, 'radar.hackthe.world')).toBeNull();
    }
  });
});

describe('visitor hashing', () => {
  it('is stable for the same browser under the same salt', async () => {
    const first = await visitorHash('salt-a', '203.0.113.1', 'Mozilla/5.0');
    const second = await visitorHash('salt-a', '203.0.113.1', 'Mozilla/5.0');
    expect(first).toBe(second);
    expect(first).toMatch(/^[0-9a-f]{32}$/);
  });

  it('cannot be linked across days', async () => {
    // The salt rotates nightly and lives only in D1. This is what makes the
    // visitor count possible without a cookie, and what makes it impossible to
    // follow one person across a week — including for us.
    const monday = await visitorHash('salt-monday', '203.0.113.1', 'Mozilla/5.0');
    const tuesday = await visitorHash('salt-tuesday', '203.0.113.1', 'Mozilla/5.0');
    expect(monday).not.toBe(tuesday);
  });

  it('separates different visitors on the same salt', async () => {
    const one = await visitorHash('salt-a', '203.0.113.1', 'Mozilla/5.0');
    const two = await visitorHash('salt-a', '203.0.113.2', 'Mozilla/5.0');
    const three = await visitorHash('salt-a', '203.0.113.1', 'Safari/17');
    expect(new Set([one, two, three]).size).toBe(3);
  });
});

describe('surfaces', () => {
  it('accepts route names and refuses paths', () => {
    // A path is refused because `/scan/<id>` resolves to a scanned domain. The
    // surface column must never be able to hold one.
    expect(isSurface('home')).toBe(true);
    expect(isSurface('scan')).toBe(true);
    expect(isSurface('/scan/k3mq7xd9')).toBe(false);
    expect(isSurface('https://example.com')).toBe(false);
  });
});

describe('stats access', () => {
  it('lets nobody in when the admin list is unset or empty', () => {
    // Failing closed is the point. A deploy that loses this var should hide the
    // dashboard, not publish every metric and every reservation answer.
    for (const value of [undefined, '', '   ', ',,']) {
      expect(isAdmin(buildEnv({ ADMIN_CLERK_USER_IDS: value }), signedIn('user_admin'))).toBe(false);
    }
  });

  it('refuses a guest even when the list is configured', () => {
    expect(isAdmin(buildEnv({ ADMIN_CLERK_USER_IDS: 'user_admin' }), GUEST_ACTOR)).toBe(false);
  });

  it('admits a listed Clerk id and refuses everyone else', () => {
    const env = buildEnv({ ADMIN_CLERK_USER_IDS: ' user_admin , user_second ' });
    expect(isAdmin(env, signedIn('user_admin'))).toBe(true);
    expect(isAdmin(env, signedIn('user_second'))).toBe(true);
    expect(isAdmin(env, signedIn('user_stranger'))).toBe(false);
    // Not a prefix or substring match: `user_admin2` is a different account.
    expect(isAdmin(env, signedIn('user_admin2'))).toBe(false);
  });
});
