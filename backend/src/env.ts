/**
 * The Worker environment contract.
 *
 * Every binding, var and secret Radar can touch is declared here and nowhere
 * else. If you add one, add it to docs/ENGINEERING/ENV.md in the same commit.
 */

export interface Env {
  // --- Bindings -----------------------------------------------------------
  /** D1: users, scans, quota, saved sites, reservations. */
  DB: D1Database;
  /** Static frontend served from ./frontend. */
  ASSETS: Fetcher;
  /** Transactional notification when a new Plus reservation is stored. */
  EMAIL?: SendEmail;
  /**
   * Service binding pointing at this same Worker.
   *
   * Exists for exactly one reason: a Worker cannot fetch its own hostname over
   * the network — the subrequest bypasses the Worker and hits the origin, which
   * for a Workers-only domain is nothing, so it returns 522. Scanning
   * radar.hackthe.world therefore graded an error page until this existed.
   * See docs/ENGINEERING/GOTCHAS.md.
   */
  SELF?: Fetcher;

  // --- Vars (wrangler.toml, non-secret) -----------------------------------
  /** "production" | "staging" | "beta" | "development" */
  ENVIRONMENT: string;
  /** Absolute origin this deploy is reachable at. Used for report links and Clerk's azp check. */
  PUBLIC_BASE_URL: string;
  /** "true" enforces Turnstile on guest scans, Plus reservations and sign-in. */
  REQUIRE_TURNSTILE: string;
  /** Clerk publishable key (`pk_...`). Not secret — the frontend ships it. */
  CLERK_PUBLISHABLE_KEY?: string;
  /**
   * Turnstile site key (`0x...`). Public by design — it identifies the widget in
   * the browser. Served by GET /api/catalogue so the frontend has exactly one
   * place to read it from. Without it the frontend renders no widget, which is
   * why REQUIRE_TURNSTILE must not be "true" while this is unset.
   */
  TURNSTILE_SITE_KEY?: string;
  /**
   * Comma-separated Clerk user ids allowed to read GET /api/stats and the
   * /admin dashboard. Empty or unset means nobody — the analytics endpoint
   * fails closed rather than open. Not a secret: it is a list of opaque ids,
   * and it decides nothing on its own without a valid Clerk session.
   */
  ADMIN_CLERK_USER_IDS?: string;

  // --- Secrets (never in wrangler.toml, never logged) ---------------------
  /** Clerk Backend API key (`sk_...`). Required for sign-in. */
  CLERK_SECRET_KEY?: string;
  /**
   * Clerk's JWT public key in PEM form. Optional but recommended: when set,
   * session verification is networkless. Without it, the signing key is fetched
   * from Clerk's JWKS endpoint once per isolate.
   */
  CLERK_JWT_KEY?: string;
  /** Turnstile server-side secret. Required when REQUIRE_TURNSTILE === "true". */
  TURNSTILE_SECRET_KEY?: string;
  /**
   * TEMPORARY. Presenting this value in the X-Radar-Quota-Bypass header skips
   * the daily scan limit, so the product can be exercised end to end without
   * burning a real user's quota. Remove before public launch — see
   * docs/DECISIONS/0007-temporary-quota-bypass.md.
   */
  QUOTA_BYPASS_TOKEN?: string;
}

export type Environment = 'production' | 'staging' | 'beta' | 'development';

/**
 * Which deploy this is.
 *
 * Unrecognised values fall through to 'development', which is the only safe
 * default: `backend/src/index.ts` skips its HTTP-to-HTTPS redirect for
 * 'development', and a typo in this var must not leave a real deploy silently
 * serving plain HTTP. Anything reachable on a real hostname — production,
 * staging, beta — must therefore be spelled exactly as it is here.
 */
export function environmentOf(env: Env): Environment {
  if (env.ENVIRONMENT === 'production') return 'production';
  if (env.ENVIRONMENT === 'staging') return 'staging';
  if (env.ENVIRONMENT === 'beta') return 'beta';
  return 'development';
}

export function turnstileRequired(env: Env): boolean {
  return env.REQUIRE_TURNSTILE === 'true';
}

/** Hostname this deploy answers on. Used to route self-scans through SELF. */
export function selfHost(env: Env): string | null {
  try {
    return new URL(env.PUBLIC_BASE_URL).host.toLowerCase();
  } catch {
    return null;
  }
}
