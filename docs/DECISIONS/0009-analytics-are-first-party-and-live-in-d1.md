# 0009 — Analytics are first-party and live in D1

**Date:** 2026-08-03
**Status:** accepted

## Context

Radar had no product visibility at all. `INTENT/METRICS.md` named twelve events,
a north star and six business metrics, and ended with "Not wired up. PostHog and
Sentry are in the stack but not integrated." The Worker emitted structured logs
covering the health metrics — scan duration, failure rate, quota hits — which
answer "is Radar working", not "is Radar worth continuing".

So the actual question on the table was unanswerable: how many people arrive, how
many of them scan, and how many of those come back or reserve a Plus place.

The obvious answer was PostHog. Three things made it wrong here.

1. **Radar would fail its own scan.** A third-party analytics script means a
   foreign origin in `script-src` and another in `connect-src`. Radar currently
   scores 105/105 partly by keeping its CSP narrow, and `QUALITY.md` requires it
   to score A or better on itself. Shipping a tracker that a scanner should be
   suspicious of, on the homepage of a scanner, is an argument we would lose.
2. **A cookie means a consent banner.** Every analytics vendor that counts
   unique visitors does it with a persistent client-side identifier. That puts a
   dialog between a visitor and the scan button — on a product whose pitch is
   "no login required, results in seconds".
3. **The interesting joins are already in D1.** "Median score of scanned sites",
   "accounts that ran a scan", "what did reservers ask for" all need `scans`,
   `users` and `plus_reservations`. Exported to a vendor they are two
   disconnected datasets and neither one answers the question.

## Decision

Radar records its own analytics, into its own D1 database.

- An `events` table, one row per event, written by the Worker.
- Event names and per-event property keys are a **closed allowlist** in
  `backend/src/lib/analytics.ts`. Unknown names are rejected; unknown properties
  are dropped.
- **Client-reported events and Worker-emitted events are separate sets.**
  `POST /api/events` accepts only behavioural events (`page_view`,
  `scan_started`, `report_shared`, the prompt and sign-in events). Anything that
  states a business outcome — `plus_reserved`, `signin_completed`,
  `scan_completed`, `report_viewed`, `site_saved` — is written by the handler
  that performed it and is refused from the public endpoint.
- **Unique visitors use a daily-rotating salt held in D1**, not a cookie and not
  a static secret. `visitor_hash = HMAC(salt_of_today, ip + user-agent)`. The IP
  is never stored. Deleting a day's salt row makes that day's hashes
  permanently unlinkable.
- **The scanned domain never enters `events`**, under any property name, and
  `page_view` carries a route name rather than a path so `/scan/<id>` cannot
  smuggle one in.
- `GET /api/stats` and `/admin` are gated on a Clerk user id being present in
  `ADMIN_CLERK_USER_IDS`. Empty means nobody. Non-members get `404`, not `403`.
- No third-party analytics script ships on any Radar page.

## Business reason

The decision this instruments is whether to keep building Radar at all. That
decision deserves numbers that are hard to get wrong and hard to inflate:

- Splitting client from server events means the reservation count cannot be
  moved by anyone with curl. The one number the decision leans on hardest is the
  one nobody outside the Worker can write.
- No cookie means no consent dialog, which means the funnel measures the product
  rather than measuring a banner.
- Keeping it in D1 means "what did the people who reserved a place actually ask
  for" is a join, not an export.

The cost is honest and stated in the response: visitors are per-day uniques
summed, so a returning visitor counts more than once. A vendor would give a
lower, prettier number by tracking people across days, which is the thing we
declined to do.

## Impact

**Easier.** Any new metric is a query against a table we already own. Retention,
deletion and "what do we hold about a visitor" have one answer each. The privacy
claims on the site are claims about our own code.

**Harder.** No funnel builder, no session replay, no cohort UI — the dashboard
shows what someone wrote a query for. Cross-day retention (is the same person
back next week?) is not merely unbuilt but deliberately impossible; measuring it
means accounts, not tracking. Event volume is bounded by a per-visitor daily cap
and rows are pruned after 180 days, so a traffic spike degrades to missing data
rather than to a D1 bill.

**To undo it:** drop the `events` and `analytics_salts` tables, delete
`lib/analytics.ts`, `data/events.ts`, `track.ts` and the two routes, and remove
the `track(...)` calls. The event names in `INTENT/METRICS.md` are vendor-neutral
on purpose, so they carry over to a tool that takes custom events.

---

Decisions are numbered, immutable and append-only. Do not edit an accepted
decision — write a new one that supersedes it and mark the old one.
