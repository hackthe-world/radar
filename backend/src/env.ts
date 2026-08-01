/**
 * The Worker environment contract.
 *
 * Every binding, var and secret Radar can touch is declared here and nowhere
 * else. If you add one, add it to docs/ENGINEERING/ENV.md in the same commit.
 */

export interface Env {
  // --- Bindings -----------------------------------------------------------
  /** D1: users, sessions, scans, quota, saved sites, reservations. */
  DB: D1Database;
  /** Static frontend served from ./frontend. */
  ASSETS: Fetcher;

  // --- Vars (wrangler.toml, non-secret) -----------------------------------
  /** "production" | "beta" | "development" */
  ENVIRONMENT: string;
  /** Absolute origin this deploy is reachable at. Used to build report + magic links. */
  PUBLIC_BASE_URL: string;
  /** "true" enforces Turnstile on guest scans. Any other value disables it. */
  REQUIRE_TURNSTILE: string;

  /** WorkOS AuthKit client id. Not secret, but kept beside the API key. */
  WORKOS_CLIENT_ID?: string;

  // --- Secrets (never in wrangler.toml, never logged) ---------------------
  /** Turnstile server-side secret. Required when REQUIRE_TURNSTILE === "true". */
  TURNSTILE_SECRET_KEY?: string;
  /** HMAC key for session-token hashing. Required. At least 32 characters. */
  SESSION_SECRET?: string;
  /** WorkOS API key (`sk_...`). Doubles as the client secret on token exchange. */
  WORKOS_API_KEY?: string;
}

export type Environment = 'production' | 'beta' | 'development';

export function environmentOf(env: Env): Environment {
  if (env.ENVIRONMENT === 'production') return 'production';
  if (env.ENVIRONMENT === 'beta') return 'beta';
  return 'development';
}

export function turnstileRequired(env: Env): boolean {
  return env.REQUIRE_TURNSTILE === 'true';
}
