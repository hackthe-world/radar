/**
 * WorkOS AuthKit client.
 *
 * Radar does not use the WorkOS Node SDK: it pulls in Node built-ins that are
 * not worth the compatibility surface for the three calls we make. This file is
 * the entire integration, written against the same HTTP API the SDK targets.
 *
 * Division of responsibility:
 *   WorkOS owns identity  — who this person is, how they proved it, MFA, SSO.
 *   Radar owns the session — an opaque cookie backed by a row in D1.
 *
 * That means WorkOS access and refresh tokens are never stored and never sent
 * to the browser. The one WorkOS value Radar keeps is the session id (`sid`),
 * because global sign-out needs it.
 */

import { ApiError } from './errors.js';

const WORKOS_API_BASE = 'https://api.workos.com';
const AUTHENTICATE_TIMEOUT_MS = 8_000;

export interface WorkOsConfig {
  clientId: string;
  apiKey: string;
  redirectUri: string;
}

export function workOsConfig(env: {
  WORKOS_CLIENT_ID?: string;
  WORKOS_API_KEY?: string;
  PUBLIC_BASE_URL: string;
}): WorkOsConfig {
  const clientId = env.WORKOS_CLIENT_ID;
  const apiKey = env.WORKOS_API_KEY;

  if (clientId === undefined || clientId === '' || apiKey === undefined || apiKey === '') {
    throw new ApiError('internal_error', 'Sign-in is temporarily unavailable.', {
      internal: 'WORKOS_CLIENT_ID or WORKOS_API_KEY is not set',
    });
  }

  return {
    clientId,
    apiKey,
    // Must match a redirect URI configured in the WorkOS dashboard exactly.
    redirectUri: `${env.PUBLIC_BASE_URL}/api/auth/callback`,
  };
}

export interface AuthorizationUrlOptions {
  /** Opaque CSRF value; returned unchanged on the callback. */
  state: string;
  /** Which AuthKit screen to land on. */
  screenHint?: 'sign-in' | 'sign-up';
  /** Prefills the email field. */
  loginHint?: string | null;
}

/** Build the AuthKit URL to redirect the browser to. */
export function authorizationUrl(config: WorkOsConfig, options: AuthorizationUrlOptions): string {
  const url = new URL('/user_management/authorize', WORKOS_API_BASE);
  url.searchParams.set('client_id', config.clientId);
  url.searchParams.set('redirect_uri', config.redirectUri);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('provider', 'authkit');
  url.searchParams.set('state', options.state);
  if (options.screenHint !== undefined) url.searchParams.set('screen_hint', options.screenHint);
  if (options.loginHint) url.searchParams.set('login_hint', options.loginHint);
  return url.toString();
}

export interface WorkOsUser {
  id: string;
  email: string;
  emailVerified: boolean;
  name: string | null;
  profilePictureUrl: string | null;
}

export interface AuthenticationResult {
  user: WorkOsUser;
  /** WorkOS session id, taken from the access token's `sid` claim. */
  sessionId: string | null;
  organizationId: string | null;
}

interface RawUser {
  id: string;
  email: string;
  email_verified: boolean;
  name: string | null;
  first_name: string | null;
  last_name: string | null;
  profile_picture_url: string | null;
}

interface RawAuthenticationResponse {
  user: RawUser;
  access_token: string;
  refresh_token: string;
  organization_id?: string;
}

/**
 * Read the `sid` claim out of the access token.
 *
 * The signature is deliberately not verified: this token arrived in the body of
 * a TLS request Radar made directly to api.workos.com using its own API key, so
 * the transport is the proof of origin. Nothing here is trusted from a client.
 */
function sessionIdFromAccessToken(accessToken: string): string | null {
  const payload = accessToken.split('.')[1];
  if (payload === undefined) return null;
  try {
    const normalised = payload.replace(/-/g, '+').replace(/_/g, '/');
    const padded = normalised.padEnd(normalised.length + ((4 - (normalised.length % 4)) % 4), '=');
    const claims = JSON.parse(atob(padded)) as { sid?: unknown };
    return typeof claims.sid === 'string' ? claims.sid : null;
  } catch {
    return null;
  }
}

/** Exchange the one-time authorization code for the authenticated user. */
export async function authenticateWithCode(
  config: WorkOsConfig,
  options: { code: string; ipAddress: string | null; userAgent: string | null },
): Promise<AuthenticationResult> {
  const body: Record<string, string> = {
    client_id: config.clientId,
    client_secret: config.apiKey,
    grant_type: 'authorization_code',
    code: options.code,
  };
  if (options.ipAddress !== null && options.ipAddress !== 'unknown') body.ip_address = options.ipAddress;
  if (options.userAgent !== null) body.user_agent = options.userAgent;

  let response: Response;
  try {
    response = await fetch(`${WORKOS_API_BASE}/user_management/authenticate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(AUTHENTICATE_TIMEOUT_MS),
    });
  } catch (cause) {
    throw new ApiError('internal_error', 'Sign-in could not be completed. Please try again.', { internal: cause });
  }

  if (!response.ok) {
    const detail = await response.text().catch(() => '<unreadable>');
    // An expired or replayed code is the user's problem to retry, not an outage.
    const status = response.status === 400 || response.status === 401 ? 'unauthorized' : 'internal_error';
    throw new ApiError(
      status,
      status === 'unauthorized'
        ? 'That sign-in link has expired. Please sign in again.'
        : 'Sign-in could not be completed. Please try again.',
      { internal: `workos authenticate responded ${response.status}: ${detail.slice(0, 500)}` },
    );
  }

  const result = (await response.json()) as RawAuthenticationResponse;
  const raw = result.user;

  return {
    user: {
      id: raw.id,
      email: raw.email.toLowerCase(),
      emailVerified: raw.email_verified,
      name: raw.name ?? [raw.first_name, raw.last_name].filter(Boolean).join(' ') ?? null,
      profilePictureUrl: raw.profile_picture_url,
    },
    sessionId: sessionIdFromAccessToken(result.access_token),
    organizationId: result.organization_id ?? null,
  };
}

/**
 * URL that ends the WorkOS session too, not just Radar's.
 * Returns null when there is no WorkOS session id to end.
 */
export function logoutUrl(sessionId: string | null, returnTo: string): string | null {
  if (sessionId === null) return null;
  const url = new URL('/user_management/sessions/logout', WORKOS_API_BASE);
  url.searchParams.set('session_id', sessionId);
  url.searchParams.set('return_to', returnTo);
  return url.toString();
}

/**
 * Revoke a WorkOS session server-side. Used on sign-out so the session is dead
 * even if the browser never follows the logout redirect.
 */
export async function revokeSession(config: WorkOsConfig, sessionId: string): Promise<void> {
  const response = await fetch(`${WORKOS_API_BASE}/user_management/sessions/revoke`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${config.apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ session_id: sessionId }),
    signal: AbortSignal.timeout(AUTHENTICATE_TIMEOUT_MS),
  });

  if (!response.ok) {
    // The local session is already gone by this point, so the user is signed out
    // of Radar either way. Surface it in logs rather than failing their request.
    throw new ApiError('internal_error', 'Signed out of Radar.', {
      internal: `workos revoke responded ${response.status}`,
    });
  }
}
