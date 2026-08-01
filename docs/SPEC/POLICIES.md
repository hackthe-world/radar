---
updated: 2026-07-31
owner: product
---

# Policies

Only policies that change how code behaves. Business policy that does not touch
the product lives in Notion.

## Report retention

| Plan | Link lifetime |
|---|---|
| Guest | 24 hours |
| Free | 48 hours |
| Plus / Team | Permanent |

Implemented in `plans.ts` (`reportTtlHours`) and `data/scans.ts` (`expiryFor`).

**Expiry is decided at creation time**, from the plan that ran the scan. A free
user's 48-hour link does not become permanent when they upgrade; their next scan
will be. That is deliberate — a link's stated lifetime should not change after it
has been shared.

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
