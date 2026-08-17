---
updated: 2026-07-31
owner: product
---

# Policies

Only policies that change how code behaves. Business policy that does not touch
the product lives in Notion.

## Report retention

| Plan | Link lifetime | May set an expiry |
|---|---|---|
| Guest | Permanent | no |
| Free | Permanent | no |
| Plus / Team | Permanent | yes |

Implemented in `plans.ts` (`temporaryLinks`) and `data/scans.ts` (`setScanExpiry`).

**Permanence is the default, on every plan, and it is free.** It used to be the
headline Plus feature — guest links died in 24 hours, free in 48. That taxed the
one behaviour the north star measures: a report that dies is a report nobody
forwards, and the link that went stale in a Slack thread was our own doing. So
the ladder was removed rather than lengthened.

**Expiry is now an opt-in, per report, by its owner.** `PATCH
/api/scan/:id/expiry` takes 1–8760 hours, or `null` to restore permanence. It is
a Plus capability because the case for it is professional — evidence about a
client's site that should not outlive the engagement — not because permanence is
worth withholding.

**Clearing an expiry is never gated.** Permanent is the state every report starts
in, so restoring it cannot be something a person has to pay for, and a lapsed
subscription must not strand a report on a countdown its owner can no longer
stop. The same reasoning is why `PATCH` reads the row through
`readScanOwnership`, which ignores expiry: `findScan` refuses to return an
expired report, and applying that to the owner would mean one wrong dropdown
choice permanently destroyed their own access to a row still sitting in D1.

**Expired rows are not deleted.** Expiry is enforced on read. This keeps an
upgraded user's history from having already been destroyed, and makes `410
report_expired` possible instead of a misleading 404.

**Open:** nothing prunes guest scans. They accumulate indefinitely. A retention
job deleting guest scans some period past `expires_at` is a known future need —
long enough that a lapsed user could still recover history, short enough that
Radar is not warehousing scans of other people's sites forever.

## Scan scope and authorization

Basic scans read only what any visitor can see: the homepage response, its
headers, its HTML, `security.txt`, and directories that page already links to.
No permission is required for that, and none is requested.

**Active discovery features are limited to verified domains.** Multi-page
crawling, admin-path discovery, `.env` and `.git` probing, and secret detection
must never run against a domain the customer has not proven they own or are
authorized to test. None of these are built yet; whichever agent builds them owns
this rule.

## What Radar will not scan

Enforced in `scanner/target.ts`: internal and reserved hostnames, private and
loopback IP ranges, cloud metadata endpoints, non-standard ports, and any scheme
other than http/https. Applied to the target and every redirect hop.

## Refunds and billing

There is no billing. Plus is an early-access reservation list capped at the
first 25 users. When billing exists, the refund *policy* belongs here and the
refund *scripts* belong in Notion.

## Abuse

Radar may block a source or a target at the Cloudflare WAF without notice when
scan volume indicates automation or when one target is being scanned repeatedly
to harass its operator. Steps in `docs/ENGINEERING/INCIDENT_RESPONSE.md`.

## Data Radar will not collect

- The scanned domain, in third-party analytics. It lives in D1 where the user put it.
- Findings or evidence, outside Radar. A report is a live list of a site's weaknesses.
- Raw IP addresses on stored rows. Hashed on sessions; raw only as an in-memory quota key.

## Not a certification

Radar reports publicly visible configuration at a moment in time. It does not
certify, guarantee or prove that a site is secure, and it is not a penetration
test.

This is enforced, not just stated: `docs/INTENT/banned-words.txt` bans
"certified secure", "pentested", "100% secure", "bulletproof" and their
relatives, and `npm run validate` fails the deploy on a hit.
