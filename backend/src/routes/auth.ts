/**
 * Sign-in via WorkOS AuthKit.
 *
 * GET  /api/auth/start     — redirect the browser to AuthKit
 * GET  /api/auth/callback  — exchange the code, open a Radar session, redirect back
 * POST /api/auth/signout   — end the Radar session and the WorkOS one
 *
 * Radar never renders a sign-in form and never handles a password. AuthKit owns
 * the credential surface; this file owns the session that results from it.
 */

import { sessionSecret } from '../auth.js';
import { claimScansForUser } from '../data/scans.js';
import {
  createSession,
  deleteSession,
  OAUTH_STATE_TTL_SECONDS,
  pruneExpiredSessions,
  SESSION_TTL_SECONDS,
} from '../data/sessions.js';
import { recordLogin, upsertUserFromWorkOs } from '../data/users.js';
import {
  clearedOauthStateCookie,
  clearedSessionCookie,
  oauthStateCookie,
  OAUTH_STATE_COOKIE,
  parseOauthStateCookie,
  readCookie,
  safeReturnPath,
  sessionCookie,
} from '../lib/cookies.js';
import { generateSecretToken, hashToken, timingSafeEqual } from '../lib/crypto.js';
import { ApiError } from '../lib/errors.js';
import { clientIp, json } from '../lib/http.js';
import { logInfo, logWarn } from '../lib/log.js';
import type { RequestContext } from '../router.js';
import { authenticateWithCode, authorizationUrl, logoutUrl, revokeSession, workOsConfig } from '../lib/workos.js';

/** Cookies are Secure everywhere except local `wrangler dev` over http. */
function useSecureCookie(url: URL): boolean {
  return url.protocol === 'https:';
}

/**
 * Send the browser to AuthKit.
 *
 * A redirect rather than JSON, so a plain `<a href="/api/auth/start">` works and
 * the frontend needs no sign-in logic of its own.
 */
export async function startSignIn(context: RequestContext): Promise<Response> {
  const { env, url } = context;
  const config = workOsConfig(env);

  const nonce = generateSecretToken();
  const returnTo = safeReturnPath(url.searchParams.get('returnTo'));
  const screenHintParam = url.searchParams.get('screenHint');
  const screenHint = screenHintParam === 'sign-up' ? 'sign-up' : 'sign-in';

  const destination = authorizationUrl(config, {
    state: nonce,
    screenHint,
    loginHint: url.searchParams.get('email'),
  });

  return new Response(null, {
    status: 302,
    headers: {
      Location: destination,
      'Set-Cookie': oauthStateCookie(nonce, returnTo, OAUTH_STATE_TTL_SECONDS, useSecureCookie(url)),
      'Cache-Control': 'no-store',
    },
  });
}

/**
 * Redirect the user back into the app with an error the frontend can render.
 *
 * The callback is reached by a browser navigation, not fetch(), so a JSON error
 * body would be shown as raw text. Failures come back as a query parameter on a
 * real page instead.
 */
function failToApp(env: { PUBLIC_BASE_URL: string }, reason: string, secure: boolean): Response {
  const destination = new URL('/', env.PUBLIC_BASE_URL);
  destination.searchParams.set('authError', reason);
  return new Response(null, {
    status: 302,
    headers: {
      Location: destination.toString(),
      'Set-Cookie': clearedOauthStateCookie(secure),
      'Cache-Control': 'no-store',
    },
  });
}

export async function handleCallback(context: RequestContext): Promise<Response> {
  const { request, env, url, now, log } = context;
  const secure = useSecureCookie(url);

  // AuthKit reports its own failures on the redirect rather than in a body.
  const authKitError = url.searchParams.get('error');
  if (authKitError !== null) {
    logWarn(log, 'authkit_returned_error', {
      error: authKitError,
      description: url.searchParams.get('error_description'),
    });
    return failToApp(env, 'provider_error', secure);
  }

  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  const stored = parseOauthStateCookie(readCookie(request, OAUTH_STATE_COOKIE));

  if (code === null || state === null || stored === null) {
    return failToApp(env, 'invalid_callback', secure);
  }
  // The nonce came from us, went to AuthKit, and came back. If it does not match
  // the cookie we set, this callback was not started by this browser.
  if (!timingSafeEqual(state, stored.nonce)) {
    logWarn(log, 'oauth_state_mismatch', {});
    return failToApp(env, 'state_mismatch', secure);
  }

  const config = workOsConfig(env);
  const secret = sessionSecret(env);
  const nowSeconds = Math.floor(now.getTime() / 1000);
  const ip = clientIp(request);
  const userAgent = request.headers.get('User-Agent')?.slice(0, 255) ?? null;

  let authentication;
  try {
    authentication = await authenticateWithCode(config, { code, ipAddress: ip, userAgent });
  } catch (cause) {
    const error = cause instanceof ApiError ? cause : null;
    logWarn(log, 'workos_authenticate_failed', { internal: error?.internal ?? String(cause) });
    return failToApp(env, error?.code === 'unauthorized' ? 'expired_code' : 'signin_failed', secure);
  }

  const user = await upsertUserFromWorkOs(env.DB, authentication.user, nowSeconds);
  const session = await createSession(env.DB, {
    userId: user.id,
    workosSessionId: authentication.sessionId,
    secret,
    now: nowSeconds,
    userAgent,
    ipHash: await hashToken(ip, secret),
  });

  await recordLogin(env.DB, user.id, nowSeconds);

  // Guest scans run in this browser before signing in are attached to the new
  // account, so a sign-in prompted by a scan does not throw that scan away.
  // The ids ride along in the returnTo path as ?claim=a,b — the frontend puts
  // them there, and worst case a user claims a scan nobody else owns.
  const claimed = await claimGuestScans(env.DB, stored.returnTo, user.id);

  context.ctx.waitUntil(pruneExpiredSessions(env.DB, nowSeconds));

  logInfo(log, 'signin_completed', { userId: user.id, claimedScans: claimed, newAccount: user.lastLoginAt === null });

  const destination = new URL(stored.returnTo, env.PUBLIC_BASE_URL);
  const headers = new Headers({ Location: destination.toString(), 'Cache-Control': 'no-store' });
  headers.append('Set-Cookie', sessionCookie(session.token, SESSION_TTL_SECONDS, secure));
  headers.append('Set-Cookie', clearedOauthStateCookie(secure));

  return new Response(null, { status: 302, headers });
}

/** Pull `?claim=id1,id2` out of the return path and attach those scans. */
async function claimGuestScans(db: D1Database, returnTo: string, userId: string): Promise<number> {
  const queryStart = returnTo.indexOf('?');
  if (queryStart === -1) return 0;
  const params = new URLSearchParams(returnTo.slice(queryStart + 1));
  const raw = params.get('claim');
  if (raw === null) return 0;

  const ids = raw
    .split(',')
    .map((id) => id.trim())
    .filter((id) => id.length > 0 && id.length <= 64)
    .slice(0, 20);

  return claimScansForUser(db, ids, userId);
}

export async function signOut(context: RequestContext): Promise<Response> {
  const { env, actor, url, log } = context;
  const secure = useSecureCookie(url);

  if (actor.sessionToken === null) {
    return json({ signedOut: true, logoutUrl: null }, { headers: { 'Set-Cookie': clearedSessionCookie(secure) } });
  }

  const workosSessionId = await deleteSession(env.DB, actor.sessionToken, sessionSecret(env));

  // The Radar session is already gone. Ending the WorkOS one is best-effort:
  // if it fails the user is still signed out here, and the returned logoutUrl
  // gives the browser a second chance to finish the job.
  if (workosSessionId !== null) {
    try {
      await revokeSession(workOsConfig(env), workosSessionId);
    } catch (cause) {
      logWarn(log, 'workos_revoke_failed', { internal: String(cause) });
    }
  }

  logInfo(log, 'signout_completed', { userId: actor.user?.id ?? null });

  return json(
    { signedOut: true, logoutUrl: logoutUrl(workosSessionId, env.PUBLIC_BASE_URL) },
    { headers: { 'Set-Cookie': clearedSessionCookie(secure) } },
  );
}
