/**
 * Cookie reading.
 *
 * Radar sets no cookies. Clerk owns the session and sets `__session` itself on
 * the same origin; this Worker only reads it. There is nothing here to sign,
 * expire or rotate — that is the whole point of letting Clerk own sessions.
 */

/** Set by ClerkJS on the same origin. Contains the session JWT. */
export const CLERK_SESSION_COOKIE = '__session';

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

/**
 * Constrain a post-sign-in destination to a path on this site.
 *
 * Clerk handles the sign-in redirect itself, but any endpoint that echoes a
 * caller-supplied path is an open redirect waiting to happen, so the guard
 * stays available.
 */
export function safeReturnPath(candidate: string | null): string {
  if (candidate === null || candidate === '') return '/';
  // Reject anything that could be read as a scheme or a protocol-relative URL.
  if (!candidate.startsWith('/') || candidate.startsWith('//') || candidate.startsWith('/\\')) return '/';
  if (candidate.length > 512) return '/';
  return candidate;
}
