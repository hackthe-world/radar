-- Radar initial schema.
--
-- Conventions used throughout:
--   * ids are opaque text, generated in the Worker (see lib/crypto.ts)
--   * timestamps are epoch seconds (INTEGER), always UTC
--   * secrets are stored as HMAC digests, never raw
--   * every foreign key cascades on delete so "delete my account" is one statement

-- Accounts ------------------------------------------------------------------
--
-- Identity lives in WorkOS. This table is the Radar-side projection of it: the
-- WorkOS user id is the join key, and email/name are cached copies refreshed on
-- every sign-in. Radar never stores credentials, and there is no password,
-- magic-link or MFA state here to leak.

CREATE TABLE users (
  id             TEXT PRIMARY KEY,
  workos_user_id TEXT NOT NULL,
  email          TEXT NOT NULL,
  name           TEXT,
  plan           TEXT NOT NULL DEFAULT 'free' CHECK (plan IN ('free', 'plus', 'team')),
  created_at     INTEGER NOT NULL,
  last_login_at  INTEGER
);

-- The WorkOS id is the identity. Email is indexed for lookup and support, but
-- it is not unique: WorkOS allows an address to change, and two rows briefly
-- sharing one during a migration must not break sign-in.
CREATE UNIQUE INDEX idx_users_workos_id ON users (workos_user_id);
CREATE INDEX idx_users_email ON users (email);

CREATE TABLE sessions (
  id                TEXT PRIMARY KEY,    -- HMAC of the cookie token
  user_id           TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  -- The `sid` claim from the WorkOS access token. Needed to end the WorkOS
  -- session on sign-out. NULL when WorkOS did not issue one.
  workos_session_id TEXT,
  created_at        INTEGER NOT NULL,
  expires_at        INTEGER NOT NULL,
  user_agent        TEXT,
  ip_hash           TEXT
);

CREATE INDEX idx_sessions_user ON sessions (user_id);
CREATE INDEX idx_sessions_expires ON sessions (expires_at);

-- Scans ---------------------------------------------------------------------

CREATE TABLE scans (
  id             TEXT PRIMARY KEY,
  user_id        TEXT REFERENCES users (id) ON DELETE CASCADE,  -- NULL = guest scan
  target_host    TEXT NOT NULL,
  target_url     TEXT NOT NULL,
  score          INTEGER NOT NULL,
  grade          TEXT NOT NULL,
  engine_version TEXT NOT NULL,
  -- Full unredacted ScanReport. Redaction happens per-request on read so an
  -- upgrade retroactively unlocks detail on scans already run.
  report_json    TEXT NOT NULL,
  created_at     INTEGER NOT NULL,
  -- NULL means the report link never expires (Plus and above).
  expires_at     INTEGER
);

CREATE INDEX idx_scans_user_created ON scans (user_id, created_at DESC);
CREATE INDEX idx_scans_expires ON scans (expires_at);
CREATE INDEX idx_scans_host ON scans (target_host);

-- Daily scan quota ----------------------------------------------------------
-- subject_key is "user:<id>" for signed-in scans and "ip:<address>" for guests.
-- day is a UTC date string (YYYY-MM-DD) so the window resets predictably and
-- old rows are trivially prunable.

CREATE TABLE scan_quota (
  subject_key TEXT NOT NULL,
  day         TEXT NOT NULL,
  used        INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (subject_key, day)
);

CREATE INDEX idx_scan_quota_day ON scan_quota (day);

-- Saved websites ------------------------------------------------------------

CREATE TABLE saved_sites (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  host       TEXT NOT NULL,
  label      TEXT,
  created_at INTEGER NOT NULL
);

CREATE UNIQUE INDEX idx_saved_sites_user_host ON saved_sites (user_id, host);

-- Plus early access ---------------------------------------------------------
-- Reservations, not subscriptions. Billing does not exist yet on purpose:
-- see docs/DECISIONS/0004-plus-launches-as-early-access.md.

CREATE TABLE plus_reservations (
  id                  TEXT PRIMARY KEY,
  email               TEXT NOT NULL,
  domain              TEXT,
  intended_use        TEXT,
  customer_type       TEXT,
  most_wanted_feature TEXT,
  user_id             TEXT REFERENCES users (id) ON DELETE SET NULL,
  created_at          INTEGER NOT NULL
);

CREATE UNIQUE INDEX idx_plus_reservations_email ON plus_reservations (email);
CREATE INDEX idx_plus_reservations_created ON plus_reservations (created_at DESC);
