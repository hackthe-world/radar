/**
 * Clerk session verification.
 *
 * Radar does not use `@clerk/backend`: it is written for Node-ish runtimes and
 * pulls in more surface than the two things this Worker actually needs — verify
 * a session token, and look up an email once per new account.
 *
 * Division of responsibility:
 *   Clerk owns identity AND the session. The `__session` cookie is the session.
 *   Radar owns entitlement — the plan, the quota, the saved sites.
 *
 * Radar issues no session of its own. There is no sessions table, no OAuth
 * callback, and no cookie Radar signs. Every request re-verifies Clerk's token,
 * which is networkless when CLERK_JWT_KEY is set.
 */

import { ApiError } from './errors.js';

const CLERK_API_BASE = 'https://api.clerk.com';
const CLERK_API_VERSION = 'v1';
/** Clerk's own tolerance for clock drift between their signer and our edge. */
const CLOCK_SKEW_MS = 5_000;
const API_TIMEOUT_MS = 8_000;

export interface ClerkConfig {
  /**
   * Backend API key. Absent is survivable when `jwtKey` is set: verification is
   * networkless, and a profile lookup simply returns nothing.
   */
  secretKey: string | undefined;
  /** PEM public key for networkless verification. Optional. */
  jwtKey: string | undefined;
  /**
   * Origins allowed in the token's `azp` claim. A Clerk instance can serve
   * several apps; without this check, a token minted for a different one of
   * them would authenticate here.
   */
  authorizedParties: string[];
}

export function clerkConfig(env: {
  CLERK_SECRET_KEY?: string;
  CLERK_JWT_KEY?: string;
  PUBLIC_BASE_URL: string;
}): ClerkConfig {
  const secretKey = env.CLERK_SECRET_KEY === '' ? undefined : env.CLERK_SECRET_KEY;
  const jwtKey = env.CLERK_JWT_KEY === '' ? undefined : env.CLERK_JWT_KEY;

  // One of the two is enough. The PEM verifies signatures without a network
  // call; the secret key fetches JWKS and profiles. Neither means no sign-in.
  if (secretKey === undefined && jwtKey === undefined) {
    throw new ApiError('internal_error', 'Sign-in is temporarily unavailable.', {
      internal: 'neither CLERK_SECRET_KEY nor CLERK_JWT_KEY is set',
    });
  }

  let origin: string;
  try {
    origin = new URL(env.PUBLIC_BASE_URL).origin;
  } catch {
    throw new ApiError('internal_error', 'Sign-in is temporarily unavailable.', {
      internal: `PUBLIC_BASE_URL is not a valid URL: ${env.PUBLIC_BASE_URL}`,
    });
  }

  return {
    secretKey,
    jwtKey,
    authorizedParties: [origin],
  };
}

/**
 * The origin ClerkJS loads from, decoded from the publishable key.
 *
 * A publishable key is `pk_(live|test)_<base64url of "<host>$">`. The frontend
 * derives the same host to build its script URL; the CSP has to allow exactly
 * that host, so both read it from the one value rather than hardcoding a
 * domain that a Clerk instance change would quietly invalidate.
 *
 * Returns null when the key is absent or malformed — the caller then emits a
 * policy with no Clerk origin, which is correct for a deploy without sign-in.
 */
export function clerkFrontendOrigin(env: { CLERK_PUBLISHABLE_KEY?: string }): string | null {
  const key = env.CLERK_PUBLISHABLE_KEY;
  if (key === undefined || key === '') return null;

  const encoded = key.split('_')[2];
  if (encoded === undefined || encoded === '') return null;

  try {
    const decoded = atob(encoded.replace(/-/g, '+').replace(/_/g, '/'));
    // Clerk terminates the host with "$".
    const host = decoded.endsWith('$') ? decoded.slice(0, -1) : decoded;
    // A CSP source must be a bare host. Anything with a slash, a space or a
    // scheme is not one, and injecting it would corrupt the whole policy.
    if (host === '' || !/^[a-z0-9.-]+$/i.test(host)) return null;
    return `https://${host}`;
  } catch {
    return null;
  }
}

// --- JWT plumbing ----------------------------------------------------------

function base64UrlToBytes(value: string): Uint8Array {
  const normalised = value.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalised.padEnd(normalised.length + ((4 - (normalised.length % 4)) % 4), '=');
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function decodeSegment(segment: string): Record<string, unknown> {
  return JSON.parse(new TextDecoder().decode(base64UrlToBytes(segment))) as Record<string, unknown>;
}

const PEM_HEADER = '-----BEGIN PUBLIC KEY-----';
const PEM_TRAILER = '-----END PUBLIC KEY-----';
/** DER prefix/suffix wrapping a 2048-bit RSA modulus in an SPKI PEM. */
const RSA_DER_PREFIX = 'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEA';
const RSA_DER_SUFFIX = 'IDAQAB';

/**
 * Turn Clerk's dashboard PEM into a JWK.
 *
 * This is byte-for-byte what Clerk's own SDK does: strip the PEM armour and the
 * fixed DER wrapper, and what is left is the base64url modulus.
 */
function pemToJwk(pem: string): JsonWebKey {
  const modulus = pem
    .replace(/\r\n|\n|\r/g, '')
    .replace(PEM_HEADER, '')
    .replace(PEM_TRAILER, '')
    .replace(RSA_DER_PREFIX, '')
    .replace(RSA_DER_SUFFIX, '')
    .trim()
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
  return { kty: 'RSA', alg: 'RS256', n: modulus, e: 'AQAB', ext: true };
}

/**
 * JWKS cache, keyed by `kid`.
 *
 * Module scope, so it survives for the life of the isolate. Clerk rotates keys
 * rarely; an unknown `kid` forces a refetch, which is the correct trigger.
 */
const jwksCache = new Map<string, JsonWebKey>();
let jwksFetchedAt = 0;
const JWKS_MIN_REFETCH_MS = 60_000;

async function loadJwkFromClerk(config: ClerkConfig, kid: string): Promise<JsonWebKey> {
  const cached = jwksCache.get(kid);
  if (cached !== undefined) return cached;

  // An unknown kid right after a refetch means the token is not ours, not that
  // the cache is cold. Refusing to refetch protects Clerk from a hot loop.
  if (Date.now() - jwksFetchedAt < JWKS_MIN_REFETCH_MS && jwksCache.size > 0) {
    throw new ApiError('unauthorized', 'Your session is no longer valid. Please sign in again.', {
      internal: `unknown JWT kid ${kid} and JWKS was refreshed recently`,
    });
  }

  let response: Response;
  try {
    response = await fetch(`${CLERK_API_BASE}/${CLERK_API_VERSION}/jwks`, {
      headers: { Authorization: `Bearer ${config.secretKey}` },
      signal: AbortSignal.timeout(API_TIMEOUT_MS),
    });
  } catch (cause) {
    throw new ApiError('internal_error', 'Sign-in is temporarily unavailable.', { internal: cause });
  }
  if (!response.ok) {
    throw new ApiError('internal_error', 'Sign-in is temporarily unavailable.', {
      internal: `clerk jwks responded ${response.status}`,
    });
  }

  const body = (await response.json()) as { keys?: Array<JsonWebKey & { kid?: string }> };
  jwksCache.clear();
  for (const key of body.keys ?? []) {
    if (typeof key.kid === 'string') jwksCache.set(key.kid, key);
  }
  jwksFetchedAt = Date.now();

  const found = jwksCache.get(kid);
  if (found === undefined) {
    throw new ApiError('unauthorized', 'Your session is no longer valid. Please sign in again.', {
      internal: `kid ${kid} not present in Clerk JWKS`,
    });
  }
  return found;
}

async function importVerifyKey(jwk: JsonWebKey): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'jwk',
    jwk,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['verify'],
  );
}

export interface ClerkSession {
  /** Clerk user id (`sub`). This is the identity. */
  userId: string;
  /** Clerk session id (`sid`), when present. */
  sessionId: string | null;
  /** Organization id (`org_id`), when the session is scoped to one. */
  organizationId: string | null;
}

function unauthorized(internal: string): ApiError {
  return new ApiError('unauthorized', 'Your session is no longer valid. Please sign in again.', { internal });
}

/**
 * Verify a Clerk session token and return who it belongs to.
 *
 * Networkless when `CLERK_JWT_KEY` is set; otherwise the signing key is fetched
 * from Clerk's JWKS endpoint once per isolate.
 */
export async function verifySessionToken(
  config: ClerkConfig,
  token: string,
  nowMs: number,
): Promise<ClerkSession> {
  const parts = token.split('.');
  if (parts.length !== 3) throw unauthorized('token is not a three-part JWT');
  const [rawHeader, rawPayload, rawSignature] = parts as [string, string, string];

  let header: Record<string, unknown>;
  let payload: Record<string, unknown>;
  try {
    header = decodeSegment(rawHeader);
    payload = decodeSegment(rawPayload);
  } catch (cause) {
    throw unauthorized(`token segments are not valid base64url JSON: ${String(cause)}`);
  }

  if (header.alg !== 'RS256') throw unauthorized(`unexpected alg ${String(header.alg)}`);
  if (header.typ !== undefined && header.typ !== 'JWT') throw unauthorized(`unexpected typ ${String(header.typ)}`);

  const jwk =
    config.jwtKey !== undefined && config.jwtKey !== ''
      ? pemToJwk(config.jwtKey)
      : await loadJwkFromClerk(config, typeof header.kid === 'string' ? header.kid : '');

  const key = await importVerifyKey(jwk);
  const signed = new TextEncoder().encode(`${rawHeader}.${rawPayload}`);
  const signatureBytes = base64UrlToBytes(rawSignature);

  const valid = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, signatureBytes, signed);
  if (!valid) throw unauthorized('signature did not verify');

  // Signature is good; now the claims. Order matters only for error clarity.
  const exp = typeof payload.exp === 'number' ? payload.exp : null;
  const nbf = typeof payload.nbf === 'number' ? payload.nbf : null;
  const sub = typeof payload.sub === 'string' ? payload.sub : null;

  if (exp === null) throw unauthorized('token has no exp claim');
  if (exp * 1000 + CLOCK_SKEW_MS < nowMs) throw unauthorized('token has expired');
  if (nbf !== null && nbf * 1000 - CLOCK_SKEW_MS > nowMs) throw unauthorized('token is not yet valid');
  if (sub === null || sub === '') throw unauthorized('token has no sub claim');

  // `azp` scopes a token to the origin it was minted for. Clerk omits it for
  // some token types; when present it must match one of ours.
  const azp = payload.azp;
  if (typeof azp === 'string' && azp !== '' && !config.authorizedParties.includes(azp)) {
    throw unauthorized(`azp ${azp} is not an authorized party`);
  }

  return {
    userId: sub,
    sessionId: typeof payload.sid === 'string' ? payload.sid : null,
    organizationId: typeof payload.org_id === 'string' ? payload.org_id : null,
  };
}

// --- Backend API -----------------------------------------------------------

export interface ClerkUserProfile {
  email: string | null;
  name: string | null;
}

interface RawClerkUser {
  primary_email_address_id: string | null;
  email_addresses: Array<{ id: string; email_address: string }>;
  first_name: string | null;
  last_name: string | null;
  username: string | null;
}

/**
 * Fetch a user's profile from Clerk.
 *
 * Called once, when a Radar account row is first created — the session token
 * carries no email by default. Everything after that reads the cached copy in
 * D1, so the steady state makes no network call at all.
 */
export async function fetchUserProfile(config: ClerkConfig, clerkUserId: string): Promise<ClerkUserProfile> {
  if (config.secretKey === undefined) return { email: null, name: null };

  let response: Response;
  try {
    response = await fetch(`${CLERK_API_BASE}/${CLERK_API_VERSION}/users/${encodeURIComponent(clerkUserId)}`, {
      headers: { Authorization: `Bearer ${config.secretKey}` },
      signal: AbortSignal.timeout(API_TIMEOUT_MS),
    });
  } catch (cause) {
    // A profile lookup failure must not block the request. The account is
    // created with a null email and refreshed on a later sign-in.
    return { email: null, name: null };
  }
  if (!response.ok) return { email: null, name: null };

  const user = (await response.json()) as RawClerkUser;
  const primary =
    user.email_addresses?.find((address) => address.id === user.primary_email_address_id) ??
    user.email_addresses?.[0];

  const name = [user.first_name, user.last_name].filter(Boolean).join(' ').trim();
  return {
    email: primary?.email_address?.toLowerCase() ?? null,
    name: name !== '' ? name : (user.username ?? null),
  };
}
