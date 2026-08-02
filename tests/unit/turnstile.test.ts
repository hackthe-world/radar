/**
 * Turnstile: the enforcement switch, and the public configuration the frontend
 * reads to decide whether to render a widget at all.
 *
 * The failure this file exists to prevent: enforcement turned on while the site
 * key is unset. The Worker would then reject every guest scan for a missing
 * token while the frontend, having no key, renders no widget to produce one —
 * a scanner nobody can use, with nothing in the logs to explain why.
 */

import { describe, expect, it } from 'vitest';

import type { Env } from '../../backend/src/env.js';
import { turnstileRequired } from '../../backend/src/env.js';
import { ApiError } from '../../backend/src/lib/errors.js';
import { verifyTurnstile } from '../../backend/src/lib/turnstile.js';
import { getCatalogue } from '../../backend/src/routes/meta.js';
import type { RequestContext } from '../../backend/src/router.js';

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

function buildContext(env: Env): RequestContext {
  return { env } as RequestContext;
}

describe('turnstile enforcement switch', () => {
  it('treats only the exact string "true" as on', () => {
    // A var is a string. "1", "yes" and "TRUE" all read as truthy to a careless
    // check, and an abuse control that turns itself on by accident is as bad as
    // one that stays off by accident.
    expect(turnstileRequired(buildEnv({ REQUIRE_TURNSTILE: 'true' }))).toBe(true);
    for (const value of ['false', 'TRUE', '1', 'yes', '']) {
      expect(turnstileRequired(buildEnv({ REQUIRE_TURNSTILE: value }))).toBe(false);
    }
  });

  it('does nothing at all while enforcement is off', async () => {
    // No token, no secret, no network call. This is what lets the widget ship
    // before the secret exists without breaking scans in between.
    await expect(verifyTurnstile(buildEnv(), null, '203.0.113.1')).resolves.toBeUndefined();
  });

  it('refuses the request rather than failing open when the secret is missing', async () => {
    const env = buildEnv({ REQUIRE_TURNSTILE: 'true', TURNSTILE_SECRET_KEY: undefined });
    await expect(verifyTurnstile(env, 'a-token', '203.0.113.1')).rejects.toMatchObject({
      code: 'internal_error',
    });
  });

  it('rejects a missing token when enforcement is on', async () => {
    const env = buildEnv({ REQUIRE_TURNSTILE: 'true', TURNSTILE_SECRET_KEY: 'secret' });
    const error = await verifyTurnstile(env, null, '203.0.113.1').catch((thrown: unknown) => thrown);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).code).toBe('turnstile_failed');
    expect((error as ApiError).status).toBe(403);
  });
});

describe('catalogue turnstile configuration', () => {
  async function catalogueBody(env: Env): Promise<Record<string, any>> {
    const response = await getCatalogue(buildContext(env));
    return (await response.json()) as Record<string, any>;
  }

  it('serves the site key and the enforcement flag together', async () => {
    // Both, or the frontend cannot tell "no widget configured" from "widget
    // configured but optional" — which decides whether submit should block.
    const body = await catalogueBody(
      buildEnv({ TURNSTILE_SITE_KEY: '0x4AAAAAAA', REQUIRE_TURNSTILE: 'true' }),
    );
    expect(body.turnstile).toEqual({ siteKey: '0x4AAAAAAA', required: true });
  });

  it('reports a null site key rather than an empty string', async () => {
    // An unset dashboard var arrives as "", which is truthy enough to render a
    // widget with no sitekey and produce a silent Turnstile error instead of a
    // clean "not configured".
    const body = await catalogueBody(buildEnv({ TURNSTILE_SITE_KEY: '' }));
    expect(body.turnstile).toEqual({ siteKey: null, required: false });
  });

  it('still exposes the Clerk publishable key alongside it', async () => {
    const body = await catalogueBody(buildEnv({ CLERK_PUBLISHABLE_KEY: 'pk_live_abc' }));
    expect(body.clerk).toEqual({ publishableKey: 'pk_live_abc' });
  });
});
