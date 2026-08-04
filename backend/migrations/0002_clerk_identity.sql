-- Move identity from WorkOS to Clerk, and stop keeping sessions at all.
--
-- Clerk owns the session: the `__session` cookie it sets IS the session, and
-- Radar verifies it per request. There is nothing left for a sessions table to
-- hold, so it goes rather than sitting empty as a trap for the next reader.
--
-- Safe to run destructively: no account had been created under WorkOS. Every
-- existing scan is a guest scan with user_id IS NULL, so dropping `users`
-- orphans nothing.

DROP TABLE IF EXISTS sessions;
DROP TABLE IF EXISTS login_tokens;
DROP TABLE IF EXISTS users;

CREATE TABLE users (
  id            TEXT PRIMARY KEY,
  clerk_user_id TEXT NOT NULL,
  -- Cached from Clerk's Backend API. NULL when a profile lookup failed; the
  -- account still works, and the next refresh fills it in.
  email         TEXT,
  name          TEXT,
  plan          TEXT NOT NULL DEFAULT 'free' CHECK (plan IN ('free', 'plus', 'team')),
  created_at    INTEGER NOT NULL,
  -- Doubles as the profile-cache timestamp: a row older than a day gets its
  -- email and name refreshed on the next request.
  last_seen_at  INTEGER
);

-- The Clerk id is the identity. Email is indexed for lookup and support, but
-- deliberately not UNIQUE: Clerk allows an address to move between users.
CREATE UNIQUE INDEX idx_users_clerk_id ON users (clerk_user_id);
CREATE INDEX idx_users_email ON users (email);
