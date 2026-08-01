/**
 * Cookie handling.
 *
 * Two cookies exist:
 *   radar_session — opaque session token. All authority lives in the `sessions`
 *                   row it points at; the cookie itself asserts nothing.
 *   radar_oauth   — short-lived CSRF nonce plus the post-sign-in destination,
 *                   set before redirecting to AuthKit and cleared on callback.
 */

export const SESSION_COOKIE = 'radar_session';
export const OAUTH_STATE_COOKIE = 'radar_oauth';

export function readCookie(request: Request, name: string): string | null {
  const header = request.headers.get('Cookie');
  if (!header) return null;
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index === -1) continue;
    if (part.slice(0, index).trim() === name) {
      return decodeURIComponent(part.slice(index + 1).trim());
    }
  }
  return null;
}

function serialise(name: string, value: string, attributes: string[]): string {
  return [`${name}=${encodeURIComponent(value)}`, ...attributes].join('; ');
}

export function sessionCookie(token: string, maxAgeSeconds: number, secure: boolean): string {
  const attributes = ['Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${maxAgeSeconds}`];
  if (secure) attributes.push('Secure');
  return serialise(SESSION_COOKIE, token, attributes);
}

export function clearedSessionCookie(secure: boolean): string {
  const attributes = ['Path=/', 'HttpOnly', 'SameSite=Lax', 'Max-Age=0'];
  if (secure) attributes.push('Secure');
  return serialise(SESSION_COOKIE, '', attributes);
}

/**
 * The OAuth state cookie holds `<nonce>.<returnTo>`.
 *
 * SameSite=Lax is required, not incidental: the callback arrives as a
 * cross-site top-level GET redirect from AuthKit, and SameSite=Strict would
 * withhold the cookie on exactly that request.
 */
export function oauthStateCookie(nonce: string, returnTo: string, maxAgeSeconds: number, secure: boolean): string {
  const attributes = ['Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${maxAgeSeconds}`];
  if (secure) attributes.push('Secure');
  return serialise(OAUTH_STATE_COOKIE, `${nonce}.${returnTo}`, attributes);
}

export function clearedOauthStateCookie(secure: boolean): string {
  const attributes = ['Path=/', 'HttpOnly', 'SameSite=Lax', 'Max-Age=0'];
  if (secure) attributes.push('Secure');
  return serialise(OAUTH_STATE_COOKIE, '', attributes);
}

export interface OauthState {
  nonce: string;
  returnTo: string;
}

export function parseOauthStateCookie(raw: string | null): OauthState | null {
  if (raw === null) return null;
  const separator = raw.indexOf('.');
  if (separator <= 0) return null;
  return { nonce: raw.slice(0, separator), returnTo: raw.slice(separator + 1) };
}

/**
 * Constrain the post-sign-in destination to a path on this site.
 *
 * Without this the `returnTo` parameter is an open redirect, and an open
 * redirect on the sign-in route is how phishing links borrow your domain.
 */
export function safeReturnPath(candidate: string | null): string {
  if (candidate === null || candidate === '') return '/';
  // Reject anything that could be read as a scheme or a protocol-relative URL.
  if (!candidate.startsWith('/') || candidate.startsWith('//') || candidate.startsWith('/\\')) return '/';
  if (candidate.length > 512) return '/';
  return candidate;
}
