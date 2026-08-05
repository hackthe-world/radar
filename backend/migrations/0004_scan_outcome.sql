-- Separate "we graded this site" from "we never saw this site".
--
-- Radar used to grade whatever came back. When a target answers a scanner with
-- bot mitigation rather than a page — CloudFront's HTTP 202 with an empty body,
-- Cloudflare's "Just a moment", a bare 403 — every header check failed for want
-- of headers the stub was never going to carry, and the checks that pass on an
-- *absence* of evidence awarded full marks for a response containing nothing.
-- amazon.com scored 44/105 and an F describing a bot wall, with no warning.
--
-- A grade is a claim about a site, so Radar now declines to make one when it
-- never saw a page. `score` and `grade` stay populated and stay NOT NULL: the
-- numbers are still what the findings add up to and are still useful for
-- debugging. `outcome` is what says whether they mean anything.
--
-- Existing rows default to 'graded'. That is a deliberate lie of convenience —
-- some of them are bot walls — but backfilling would mean re-running every scan,
-- and the public grade distribution self-corrects as hosts are re-scanned.
--
-- See docs/DECISIONS/0010-no-grade-without-a-page.md.

ALTER TABLE scans ADD COLUMN outcome TEXT NOT NULL DEFAULT 'graded';

-- The public grade ladder groups by outcome before it groups by grade, so this
-- index carries the column the filter reads.
CREATE INDEX idx_scans_outcome_host ON scans (outcome, target_host, created_at DESC);
