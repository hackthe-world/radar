-- The Wall of Fame: sites whose owners chose to be listed publicly.
--
-- Keyed by host, not by scan. A site is on the wall or it is not; it does not
-- get on the wall once per scan. Listing the same domain three times because
-- somebody re-scanned it three times would make the page read as a log rather
-- than a roll of honour.
--
-- `listed_scan_id` records which scan the person was looking at when they opted
-- in. It is provenance, not the grade shown — see below.
--
-- **The grade is deliberately not stored here.** It is read at render time from
-- the host's most recent graded scan, and an entry whose current grade has
-- fallen below the floor simply stops appearing. Storing the grade would mean
-- the wall kept advertising an A for a site that regressed to a D six months
-- ago, which is a claim Radar would be making on that site's behalf and getting
-- wrong. This way the page cannot go stale, and it needs no cron job to stay
-- honest — the cost is one join, on a page that is cached anyway.
--
-- Opting out deletes the row. There is no `withdrawn` flag: "remove me from
-- your public list" is a request that should leave nothing behind.

CREATE TABLE wall_entries (
  host            TEXT PRIMARY KEY,
  -- Who opted in. Not shown on the page — it exists so a listing can be traced
  -- to an accountable account, and so a user can be shown their own listings.
  user_id         TEXT NOT NULL,
  listed_scan_id  TEXT NOT NULL,
  listed_at       INTEGER NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  FOREIGN KEY (listed_scan_id) REFERENCES scans (id) ON DELETE CASCADE
);

-- The wall renders newest-first within a grade band, and the "am I listed?"
-- check on a report page is a point lookup on the primary key, so this index is
-- for the listing query alone.
CREATE INDEX idx_wall_listed_at ON wall_entries (listed_at DESC);

-- Deleting an account removes its listings. A public page naming a domain is
-- exactly the sort of thing that must not survive the account that consented
-- to it, which is why both foreign keys cascade rather than SET NULL.
CREATE INDEX idx_wall_user ON wall_entries (user_id);
