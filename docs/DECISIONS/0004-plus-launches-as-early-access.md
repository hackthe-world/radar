# 0004 — Plus launches as a reservation list, not a product

**Date:** 2026-07-31
**Status:** accepted

## Context

The Plus plan promises a lot: multi-page crawling, API endpoint discovery,
admin-path discovery, `.env` and `.git` detection, secret exposure detection,
TLS certificate details and expiry tracking, scheduled scans, three kinds of
alert, regression tracking, scan comparison, webhooks, PDF reports, exports,
white-labelling and bulk scanning.

That is months of work, several of those features need infrastructure the free
scan does not (a queue, a scheduler, an external TLS service), and none of it has
been validated by anyone paying for it.

The launch plan is explicit: launch Plus as early access, collect reservations
first, add billing when users are ready to pay for the features they reserved.

## Decision

Plus ships as a **reservation list capped at the first 25 users**. No billing, no
payment provider, no subscription state.

`POST /api/plus/reserve` collects exactly the five things the launch plan asks
for: email, domain, intended use, customer type, and most-wanted paid feature.
`GET /api/plus/status` reports the real number of seats remaining.

None of the Plus *workflows* are built. What is built is the **gating**: plan
capabilities, quota tiers, report expiry and report redaction all work correctly
for `plus` today. Flipping a user's plan gives them everything Plus currently
means — detailed evidence, remediation guidance, permanent links, 25 scans a
day, 25 saved sites.

## Business reason

`most_wanted_feature` is the highest-value field in the schema. It is a direct
answer to "what should we build first", from people who raised their hand, before
a line of it exists.

Building all of Plus first risks months spent on TLS enumeration when what
everyone actually wanted was PDF reports. The reservation list finds that out for
the cost of one endpoint.

Capping at 25 is a real onboarding limit, not a scarcity tactic — `plus_status`
returns the true count, and `docs/SPEC/QUALITY.md` bans invented urgency.

## Impact

**Easier:** the launch is weeks away, not months. The Plus feature set is decided
by demand rather than by guessing.

**Harder:** there is no revenue until billing exists. Accepted deliberately —
revenue from a feature set nobody validated is worse than no revenue.

**Constraint on everyone:** do not ship UI implying Plus features are available
today. The reservation copy says "reserve early access", never "upgrade" or
"buy". Enforced by review, and by `banned-words.txt` for the overclaiming half.

**To undo:** add a payment provider, a `subscriptions` table, and webhook
handling. Plan capabilities and gating already work, so billing plugs into a
system that is already enforcing the limits.
