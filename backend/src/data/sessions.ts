/**
 * Radar session storage.
 *
 * WorkOS authenticates; Radar issues its own opaque session cookie backed by a
 * row here. The row id is the HMAC of the cookie token, so a database dump
 * contains no usable credentials.
 *
 * WorkOS access and refresh tokens are deliberately not stored. The only WorkOS
 * value kept is the session id, which sign-out needs to end the WorkOS session
 * as well as the Radar one.
 */

import { generateSecretToken, hashToken } from '../lib/crypto.js';

export const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60; // 30 days

/** How long a pending OAuth state cookie is valid. Covers a slow AuthKit sign-up. */
export const OAUTH_STATE_TTL_SECONDS = 15 * 60;

export interface SessionRow {
  id: string;
  userId: string;
  workosSessionId: string | null;
  expiresAt: number;
}

export interface IssuedSession {
  /** Raw token for the cookie. Never stored. */
  token: string;
  expiresAt: number;
}

export async function createSession(
  db: D1Database,
  options: {
    userId: string;
    workosSessionId: string | null;
    secret: string;
    now: number;
    userAgent: string | null;
    ipHash: string | null;
  },
): Promise<IssuedSession> {
  const token = generateSecretToken();
  const id = await hashToken(token, options.secret);
  const expiresAt = options.now + SESSION_TTL_SECONDS;

  await db
    .prepare(
      `INSERT INTO sessions (id, user_id, workos_session_id, created_at, expires_at, user_agent, ip_hash)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)`,
    )
    .bind(id, options.userId, options.workosSessionId, options.now, expiresAt, options.userAgent, options.ipHash)
    .run();

  return { token, expiresAt };
}

export async function findSession(
  db: D1Database,
  token: string,
  secret: string,
  now: number,
): Promise<SessionRow | null> {
  const id = await hashToken(token, secret);
  const row = await db
    .prepare('SELECT id, user_id, workos_session_id, expires_at FROM sessions WHERE id = ?1 AND expires_at > ?2')
    .bind(id, now)
    .first<{ id: string; user_id: string; workos_session_id: string | null; expires_at: number }>();
  return row === null
    ? null
    : { id: row.id, userId: row.user_id, workosSessionId: row.workos_session_id, expiresAt: row.expires_at };
}

/** Delete a session and report the WorkOS session id it held, so sign-out can end that too. */
export async function deleteSession(db: D1Database, token: string, secret: string): Promise<string | null> {
  const id = await hashToken(token, secret);
  const row = await db
    .prepare('SELECT workos_session_id FROM sessions WHERE id = ?1')
    .bind(id)
    .first<{ workos_session_id: string | null }>();
  await db.prepare('DELETE FROM sessions WHERE id = ?1').bind(id).run();
  return row?.workos_session_id ?? null;
}

/** Housekeeping for expired rows. Called opportunistically after sign-in. */
export async function pruneExpiredSessions(db: D1Database, now: number): Promise<void> {
  await db.prepare('DELETE FROM sessions WHERE expires_at < ?1').bind(now).run();
}
