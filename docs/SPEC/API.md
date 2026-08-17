---
updated: 2026-08-04
owner: backend
---

# API contract

Every endpoint Radar exposes. `scripts/check-surfaces.mjs` compares the `###`
headings in this file against the router in `backend/src/index.ts` and fails the
build if they disagree — so this file cannot drift.

**Base URL:** same origin as the frontend. There is no separate API domain, no
CORS allowance, and no API key. The frontend and the API are one Worker.

## Conventions

- Request and response bodies are JSON. `POST` requires `Content-Type: application/json`.
- Authentication is Clerk's `__session` cookie, set by ClerkJS on this origin. Send credentials
  with every call: `fetch(url, { credentials: 'same-origin' })`.
- Every response carries `X-Request-Id`. Quote it in a bug report.
- Errors always have this shape:

```json
{ "error": { "code": "quota_exceeded", "message": "Human-readable sentence.", "limit": 5 }, "requestId": "…" }
```

`message` is safe to render verbatim — it is written for the user, not the log.
Branch on `code`, never on `message`.

### Error codes

| Code | Status | Means |
|---|---|---|
| `bad_request` | 400 | Malformed body or missing field. `field` names the culprit. |
| `invalid_target` | 400 | The URL is not something Radar will scan. Show `message` under the input. |
| `unauthorized` | 401 | No valid Clerk session. Open Clerk's sign-in. |
| `not_found` | 404 | No such endpoint, report, or saved site. |
| `method_not_allowed` | 405 | The endpoint exists but not with that verb. |
| `report_expired` | 410 | The link was valid but has passed its expiry. Offer a re-scan. |
| `quota_exceeded` | 429 | Daily scan limit reached. `limit` and `resetsAt` are included. |
| `turnstile_failed` | 403 | Challenge missing or rejected. Reset the widget and retry. |
| `plan_required` | 402 | The action needs a higher plan. |
| `limit_reached` | 409 | A plan cap was hit (e.g. saved sites). |
| `scan_failed` | 502 | Radar's own failure. The scan quota is refunded automatically. |
| `internal_error` | 500 | Anything else. |

An unreachable *target* is not an error — it returns `201` with a report whose
`https_enabled` finding failed. Only Radar's own failures produce `scan_failed`.

---

## Scanning

### POST /api/scan

Run a scan. Works signed in or as a guest.

**Body**

| Field | Type | Required | Notes |
|---|---|---|---|
| `url` | string | yes | Domain or URL. `example.com`, `https://example.com/page` both work; only the origin is scanned. Max 255 chars. |
| `turnstileToken` | string | conditional | Required for guests when Turnstile enforcement is on (`REQUIRE_TURNSTILE` in `docs/ENGINEERING/ENV.md`). Currently off. |

**201 response**

```jsonc
{
  "report": { /* ScanReport, redacted for the caller's plan — see below */ },
  "reportUrl": "https://radar.hackthe.world/scan/k3mq7xd9",
  "expiresAt": null,              // always null — every scan is stored permanent
  "quota": { "used": 3, "limit": 5, "remaining": 2, "resetsAt": 1784995200, "bypassed": false }
}
```

**Scans that do not spend quota.** `quota.bypassed` is true when the daily limit
did not apply. Two things cause it, and only one of them is temporary:

| Path | Who | Lifetime |
|---|---|---|
| Operator identity | A Clerk user id in `ADMIN_CLERK_USER_IDS` | permanent |
| `X-Radar-Quota-Bypass: <token>` | Anyone holding `QUOTA_BYPASS_TOKEN` | removed before public launch |

The operator path is not a plan and is not purchasable — see `backend/src/plans.ts`
for what is. It exists because judging a scoring change means running the scanner
across a lot of sites in one sitting, and the daily limit was written to bound
strangers, not the person maintaining it. Both fail closed: an unset var and an
unset secret each mean nobody.

The header path is removed before public launch — see
`docs/DECISIONS/0007-temporary-quota-bypass.md`.

Takes anywhere from ~50ms to 12 seconds depending on how far the target is from
Cloudflare's edge. Show progress; do not let the user think it hung.

**`report.meta.notes`** carries non-fatal caveats — the target returned a 5xx so
the findings describe an error page, the homepage was not HTML, the CORS probe
did not complete. Render them above the findings when present. They are the
difference between an honest report and a confidently wrong one.

### GET /api/scan/:id

Fetch a stored report. Public by link — that is the shareable-report feature.

**200 response**

```jsonc
{
  "report": { /* ScanReport */ },
  "reportUrl": "…",
  "createdAt": 1784900000,
  "expiresAt": null,              // null = permanent, which is the default
  "isOwner": true,                // the signed-in user ran this scan
  "permanent": true,              // a fact about this row, not about the viewer
  "canSetExpiry": true            // owner, on a plan with `temporaryLinks`
}
```

`410 report_expired` once past `expiresAt`. Render that as "this link expired,
run a fresh scan", not as a 404.

### GET /badge/:target

A shields-style SVG grade badge. `/badge/example.com.svg` — the `.svg`
extension is required so the URL pastes into Markdown unmodified.

Public, unauthenticated, and **not** under `/api/` — the URL's job is to be
typed into someone else's README by hand.

**Always 200, always an SVG.** There is no 404 and no error shape. A badge that
404s puts a broken image in a stranger's README, and whoever sees it cannot tell
our bug from their typo. An unknown host, an unparseable target and a grade
below the floor all return the same neutral `unrated` badge.

**It never runs a scan.** Badges are fetched by crawlers, proxies, CI jobs and
GitHub's image cache — none of which are a person asking for a scan. Wiring a
scan to this request would make any repository a button that fires unlimited
scans at a third party from Radar's IP range. It reads the most recent stored
`graded` scan for the host and nothing else.

**Publication floor: S+, S, A, B.** Anything lower renders `unrated`, identical
to a host Radar has never seen. The two cases are deliberately
indistinguishable — if they differed, the endpoint would answer "have you
scanned this, and was it bad?" for any domain on the internet.

```
Cache-Control: public, max-age=3600, stale-while-revalidate=86400
Content-Type:  image/svg+xml; charset=utf-8
```

---

### PATCH /api/scan/:id/expiry

Set or clear a report's expiry. Owner only.

**Body**

| Field | Type | Required | Notes |
|---|---|---|---|
| `expiresInHours` | integer \| null | yes | Hours from now, 1–8760. `null` restores the link to permanent. Omitting the field is a `400`, because "no value" and "permanent" are different requests. |

**200 response**

```jsonc
{ "expiresAt": 1785000000, "permanent": false }
```

Setting an expiry needs a plan with `temporaryLinks` — `402 plan_required`
otherwise. **Clearing one never does.** Permanent is the state every report
starts in, so restoring it cannot be the thing someone has to pay for, and a
lapsed subscription must not strand a report on a countdown its owner can no
longer stop.

`404 not_found` when the id does not exist *or* belongs to someone else — the
same response either way, so poking at ids does not reveal which ones are real.
Unlike `GET`, this works on an already-expired report: the row is still there,
and an owner who set an hour to try the feature out needs a way back.

---

## Wall of Fame

A public page listing sites that scored well **and asked to be listed**. Opt-in
only, and only ever passes — it is a trophy cabinet, not a shame list.

### GET /api/wall

Public. Returns `{ entries, grades }`.

```jsonc
{
  "entries": [
    { "host": "example.com", "grade": "S+", "score": 104,
      "scanId": "k3mq7xd9", "scannedAt": 1784900000, "listedAt": 1784800000 }
  ],
  "grades": ["S+", "S", "A"]
}
```

**The grade is read live, not stored.** Each entry's grade comes from that
host's most recent `graded` scan, resolved at query time. A listed site that
regresses below the floor disappears from the wall by itself. Storing the grade
at opt-in would mean the page kept advertising an A for a site that fell to a D
six months ago — a claim Radar would be making on that site's behalf and getting
wrong — and would need a scheduled job to stay honest. This needs none.

A host whose latest scan was `unscannable` also drops off, rather than falling
back to an older passing grade. A stale pass is the specific dishonesty this
design exists to prevent.

### POST /api/wall

List a site. **Requires a session.** Body: `{ "scanId": "…" }`.

The caller must be the account that ran the scan, the scan must be `graded`,
and the grade must be S+, S or A. `201` on success.

This is **not** proof of domain ownership and does not pretend to be. It is the
strongest claim available without a DNS challenge, and it buys the two things
that matter: every listing is attached to an accountable account rather than an
anonymous request, and nobody can list a domain they have not even scanned.
Guests get a sign-in prompt, which is the right amount of friction for putting a
name on a public page.

Re-posting the same host updates which scan the listing points at but does not
change its owner — the first account to list a host keeps responsibility for it,
so a later scanner cannot quietly take over someone else's listing.

`400 bad_request` when the grade is below the floor, with `grade` and
`required` in `details`. `404 not_found` when the scan does not exist *or*
belongs to someone else — the same response either way.

### DELETE /api/wall/:host

Remove your own listing. `404` if it does not exist or is not yours; the wall
is public, so who listed a host is not something to confirm.

Opting out deletes the row outright. There is no withdrawn flag — "remove me
from your public list" should leave nothing behind.

---

## The ScanReport object

```jsonc
{
  "id": "k3mq7xd9",
  "engineVersion": "1.0.0",
  "target": { "input": "example.com", "url": "https://example.com/", "host": "example.com", "finalUrl": "https://example.com/" },
  "scannedAt": "2026-07-31T23:59:00.000Z",
  "durationMs": 3421,
  "outcome": "graded",             // or "unscannable" — see below
  "unscannableReason": null,       // "unreachable" | "no_page_served"
  "score": { "base": 78, "baseMax": 100, "bonus": 5, "bonusMax": 5, "total": 83, "max": 100, "grade": "B" },
  "summary": { "passed": 9, "warnings": 2, "failed": 2, "informational": 5 },
  "findings": [ /* Finding[] — see below */ ],
  "technology": { "server": "cloudflare", "cdn": "Cloudflare", "hosting": null, "frameworks": ["Next.js"] },
  "meta": {
    "httpStatus": 200,
    "redirectChain": [{ "url": "https://example.com/", "status": 200, "location": null }],
    "notes": []
  },
  "limits": { "plan": "guest", "detailedEvidence": false, "remediationGuidance": false, "evidenceWithheld": 7 }
}
```

### `outcome` — when there is no grade

**Branch on `outcome`, never on the score.** A grade is a claim about a website,
and Radar makes none when it never received one. `outcome` is `unscannable`
when nothing answered over HTTPS (`unreachable`), or when the response was not a
page (`no_page_served`: any status other than 200, or a 200 with an empty body).

That second case is common. `www.amazon.com` answers Radar with HTTP 202 and
zero bytes — CloudFront bot mitigation — and Cloudflare, Akamai and PerimeterX
all have an equivalent. Radar used to grade the stub 44/105 F.

An unscannable report **still carries `findings`, `score` and `grade`**. The
findings honestly describe the response that came back and are what makes a scan
debuggable; the score satisfies a `NOT NULL` column. Neither describes the
website. Clients must render an unscannable report with **no grade, no summary
tallies, and no score card or share actions** — the card carries only a score
and a grade, so any on-page warning is stripped off the moment the image
travels. See `docs/DECISIONS/0010-no-grade-without-a-page.md`.

### Finding

```jsonc
{
  "id": "hsts",                    // stable; safe as a React key or filter value
  "category": "transport",         // transport | headers | csp | cookies | content | cors | disclosure | technology
  "title": "HTTP Strict Transport Security",
  "status": "warn",                // pass | warn | fail | info | not_applicable
  "severity": "medium",            // critical | high | medium | low | info
  "points": { "earned": 5, "max": 10 },   // max: 0 means informational, never scored
  "description": "One or two sentences, already written for a non-specialist.",
  "evidence": [{ "label": "Strict-Transport-Security", "value": "max-age=300", "truncated": false }],
  "remediation": null              // string for Plus and above, null for guest/free
}
```

Render `description` and `remediation` as-is. They are the product; do not
re-word them in the UI.

**Sort order.** `findings` arrives in report order — scored checks first in
scoring order, informational ones after. Preserve it by default. If you offer a
severity sort, use `critical > high > medium > low > info`.

**Score vs. findings.** `score` is authoritative. Never re-derive it in the
frontend by summing `points.earned` — redaction may hide evidence, and a client
that recomputes will eventually disagree with the server.

### `limits` and the upgrade prompt

`limits.evidenceWithheld` is the honest count of evidence items the caller did
not receive. Use it for a specific prompt ("7 details hidden — see them on
Plus"), never a fabricated one. When `remediationGuidance` is `false`, every
`remediation` is `null`; show the fix-it panel locked rather than absent, so the
user knows what they are missing.

---

## Authentication

**Clerk owns the session. There are no auth endpoints on this API.**

The frontend mounts Clerk's components; Clerk sets a `__session` cookie on this
origin, and every API call carries it automatically. The Worker verifies that
token per request. Radar issues no cookie of its own, so there is nothing to
sign in to, call back to, or sign out of on the backend.

- **Sign in / sign up / sign out** — Clerk's components and `signOut()`. Nothing to call here.
- **Sending the session** — `credentials: 'same-origin'` on every fetch. That is the whole integration.
- **Explicit token** — `Authorization: Bearer <await getToken()>` also works, for calls where the cookie is not available.

An expired or invalid token is treated as **no token**: the request proceeds as
a guest rather than returning 401. A stale tab can still run a public scan.

### POST /api/scans/claim

Attach guest scans to the account that just signed in. Requires a session.

```jsonc
// request
{ "scanIds": ["k3mq7xd9", "p8xw2ab1"] }
// response
{ "claimed": 2, "requested": 2 }
```

Call this right after Clerk reports a sign-in, with the scan ids the browser
ran while signed out. Only unowned scans are claimable, so `claimed` may be
lower than `requested` — that is not an error.

### POST /api/auth/challenge

Verify a Turnstile token before opening Clerk's sign-in or sign-up UI. No
session required — this runs before there is one.

```jsonc
// request
{ "turnstileToken": "0.abc…" }
// response
{ "passed": true }
```

`403 turnstile_failed` when enforcement is on and the token is missing or
rejected. Returns `{ "passed": true }` without checking anything while
`REQUIRE_TURNSTILE` is `"false"`, so the frontend gate degrades to a no-op
instead of locking sign-in out.

**What this covers.** Radar's own account-creation UI, which is the path real
users take. It does **not** cover Clerk's hosted pages — a bot that talks to
Clerk's Frontend API directly never reaches this Worker. The control for that
surface is Clerk's built-in bot protection, enabled in the Clerk dashboard. Both
are wanted; neither replaces the other. See
`docs/DECISIONS/0008-turnstile-on-every-unauthenticated-surface.md`.

---

## Account

### GET /api/me

Everything the dashboard needs, in one request. Works for guests too — that is
how the homepage knows how many scans are left before sign-in.

```jsonc
{
  "authenticated": true,
  "plan": "free",
  "user": { "id": "…", "email": "you@example.com", "createdAt": 1784000000 },
  "capabilities": {
    "scansPerDay": 10, "temporaryLinks": false, "savedSites": 3, "scanHistory": 10,
    "detailedEvidence": false, "remediationGuidance": false,
    "advancedDiscovery": false, "exports": false
  },
  "quota": { "used": 2, "limit": 10, "remaining": 8, "resetsAt": 1784995200, "unmetered": false },
  "recentScans": [{ "id": "…", "targetHost": "example.com", "score": 83, "grade": "B", "outcome": "graded", "createdAt": 1784900000, "expiresAt": null }],
  "savedSites": [{ "id": "…", "host": "example.com", "label": null, "createdAt": 1784000000 }]
}
```

Drive the UI from `capabilities`, not from the plan name. When Plus limits
change, the frontend needs no edit.

`quota.unmetered` is true for an operator, whose daily limit does not apply.
`used` still counts up — the scans happened — but the count has no consequence,
so render the allowance as unlimited rather than as a number counting to zero.
Distinct from `quota.bypassed` on `POST /api/scan`, which describes one request;
this describes standing.

---

## Saved websites

All three require a session.

### GET /api/sites

```jsonc
{ "sites": [{ "id": "…", "host": "example.com", "label": "Main site", "createdAt": 1784000000 }] }
```

### POST /api/sites

Body: `{ "host": "example.com", "label": "Main site" }`. `label` is optional,
60 chars max. The host runs through the same validator as a scan target, so
anything Radar cannot scan is rejected here too.

`201` on success. `409 limit_reached` when the plan cap is hit (`limit` included)
or the site is already saved. `402 plan_required` for guests.

### DELETE /api/sites/:id

`{ "removed": true }`, or `404` if it does not exist or belongs to someone else.

---

## Plus early access

Plus is a waiting list, not a subscription. There is no billing yet, on purpose.

### POST /api/plus/reserve

| Field | Type | Required |
|---|---|---|
| `email` | string | yes |
| `customerType` | enum | yes — `individual`, `freelancer`, `agency`, `startup`, `enterprise`, `other` |
| `domain` | string | no |
| `intendedUse` | string | no, 1000 chars max |
| `mostWantedFeature` | string | no, 200 chars max |
| `turnstileToken` | string | conditional |

```jsonc
{ "reserved": true, "alreadyReserved": false, "position": 7, "withinFirstSeats": true, "seats": 25 }
```

Re-submitting the same email updates the answers and keeps the original
position. `alreadyReserved` is `true` then — say "we updated your details",
not "you're on the list" again.

A first reservation also queues one operator notification through Cloudflare
Email Sending. Notification failure does not change the response: the D1 row is
the source of truth and remains visible in `/admin`.

### GET /api/plus/status

```jsonc
{ "seats": 25, "reserved": 7, "remaining": 18, "open": true }
```

Real numbers. Do not invent scarcity the backend is not reporting.

---

## Analytics

Radar records its own product metrics. No third-party tracker, no cookie, no
consent banner — the visitor identifier is derived server-side from IP and user
agent under a salt that rotates every UTC day and never leaves D1. See
`docs/INTENT/METRICS.md` for what is recorded and `DECISIONS/0009` for why it is
first-party.

### POST /api/events

Report browser-observed events. Fire-and-forget: call it, ignore the response.

**Body**

| Field | Type | Required | Notes |
|---|---|---|---|
| `events` | array | yes | Up to 10. Each `{ name, props?, surface? }`. |
| `referrer` | string | no | Full referrer URL. Only the host is stored, and same-origin values are dropped. |

```jsonc
{
  "referrer": "https://news.ycombinator.com/item?id=1",
  "events": [{ "name": "page_view", "surface": "home", "props": { "surface": "home" } }]
}
```

**`202`** — `{ "recorded": 1 }`, or `{ "recorded": 0, "capped": true }` once a
visitor has written 400 events in a day.

**Accepted names only.** `page_view`, `scan_started`, `report_shared`,
`upgrade_prompt_shown`, `upgrade_prompt_clicked`, `signin_started`.

Anything else is **dropped silently** — a client one deploy behind should lose a
data point, not see an error on a page someone is using. The exception is a
server-owned name (`plus_reserved`, `signin_completed`, `scan_completed`), which
returns `400`: those are written by the Worker from inside the handler that did
the thing, so accepting one here would let anyone with curl invent a customer.

Unknown properties are dropped, strings are truncated to 64 characters, and the
allowlist per event lives in `backend/src/lib/analytics.ts`. **The scanned
domain is never accepted, under any property name.**

### GET /api/stats

The operator dashboard's data. `?days=` accepts 1–180, default 30.

Answers **`404`** to everyone whose Clerk user id is not in
`ADMIN_CLERK_USER_IDS` — including signed-out callers. 404 rather than 403 so it
does not confirm to a stranger that an operator dashboard exists. An empty or
unset var means nobody.

```jsonc
{
  "window": { "from": "2026-07-05", "to": "2026-08-03", "days": 30, "note": "Visitors are counted per UTC day…" },
  "totals": { "visitors": 412, "pageViews": 980, "scansStarted": 96, "scansCompleted": 88, "scansBlocked": 8,
              "reportsViewed": 61, "reportsShared": 14, "signInsStarted": 12, "accountsCreated": 7,
              "sitesSaved": 4, "reservations": 3 },
  "daily": [{ "day": "2026-08-03", "visitors": 22, "pageViews": 51, "scans": 6 }],
  "events": [{ "name": "page_view", "count": 980 }],
  "referrers": [{ "name": "news.ycombinator.com", "count": 140 }],
  "countries": [{ "name": "IN", "count": 96 }],
  "scans": { "total": 88, "byGrade": [{ "name": "F", "count": 31 }], "medianScore": 62,
             "guest": 70, "account": 18, "distinctHosts": 74 },
  "reservations": { "total": 3, "byCustomerType": [{ "name": "agency", "count": 2 }],
                    "mostWantedFeature": [{ "text": "scheduled scans", "at": 1785000000 }] },
  "accounts": { "total": 7, "createdInWindow": 7, "withAScan": 5 },
  "conversion": { "visitorToScan": 0.2330, "scanToReportView": 0.6932,
                  "visitorToAccount": 0.0170, "visitorToReservation": 0.0073 },
  "retentionDays": 180
}
```

`totals.visitors` is **the sum of daily uniques**, so someone who returns on
three days counts three times. There is no query that de-duplicates across days
— the salt rotates at midnight, which is the whole reason no cookie is needed.
`window.note` ships that caveat with the data so a reader cannot miss it.

`mostWantedFeature` is read from `plus_reservations`, not from an event.
`METRICS.md` calls it the highest-value field there is, and it is worth reading
verbatim rather than as a bucketed count.

### GET /api/public/stats

The grade distribution published at `/stats`. **Public and unauthenticated** —
no session is resolved for it, because the response is identical for everyone.

```jsonc
{
  "sites": 312,
  "grades": [
    { "grade": "S+", "sites": 2,   "share": 0.0064 },
    { "grade": "S",  "sites": 9,   "share": 0.0288 },
    { "grade": "A",  "sites": 24,  "share": 0.0769 },
    { "grade": "B",  "sites": 41,  "share": 0.1314 },
    { "grade": "C",  "sites": 58,  "share": 0.1859 },
    { "grade": "D",  "sites": 77,  "share": 0.2468 },
    { "grade": "F",  "sites": 101, "share": 0.3237 }
  ],
  "generatedAt": 1785000000
}
```

**Counts only. This endpoint never returns a website, and never may.** A public
list of which domains hold an F would be a target list assembled out of other
people's scans — the same objection that makes `/scan/:id` `noindex` and puts
`Disallow: /scan/` in `robots.txt`. Aggregate counts carry the argument without
naming anyone, so aggregate counts are all this returns.

Counted **per website, on its most recent scan**, not per scan. Counting scans
would let one person rescanning the same domain twenty times move a public
number, and a domain fixed between two scans would appear on both the old grade
and the new one.

All seven grades are always present, at zero if nothing holds them: the shape of
the ladder is the point, and a response that omitted `S+` would read as "there
is no S+ band". `share` is 0–1 and sums to 1 whenever `sites > 0`.

`Cache-Control: public, max-age=300`. This is the only unauthenticated endpoint
that aggregates the whole `scans` table, so it is the one a stranger can point a
loop at; the numbers move slowly enough that five-minute-old counts are not
meaningfully different from live ones.

---

## Meta

### GET /api/health

`200` when the database is usable, `503` otherwise.

```jsonc
{ "status": "ok", "environment": "production", "engineVersion": "1.0.0", "database": "ok" }
```

`database` is `ok`, `schema_missing` (D1 answers but migrations have not run) or
`unreachable`. It queries a real table, not `SELECT 1` — an empty database
answers `SELECT 1` happily while every scan 500s.

### GET /api/catalogue

The scoring model and plan table, served from the same constants the scanner
uses. Build the homepage "checks overview" and the pricing table from this so
there is only one copy of the numbers.

```jsonc
{
  "engineVersion": "1.0.0",
  "clerk": { "publishableKey": "pk_test_…" },
  "turnstile": { "siteKey": "0x4AAA…", "required": true },
  "scoring": {
    "baseMax": 100, "bonusMax": 5, "max": 100,
    "checks": [{ "id": "https_enabled", "points": 5 }, …],
    "bonusCheck": { "id": "permissions_policy", "points": 5 },
    "grades": [{ "grade": "S+", "min": 101, "max": 105 }, …]   // band edges, not the denominator
  },
  "plans": [{ "plan": "guest", "capabilities": { … } }, …]
}
```

`clerk.publishableKey` is `null` until Clerk is configured. It is public
configuration, not a secret; the frontend uses it to initialize ClerkJS.

`turnstile.siteKey` is the same kind of value — public, and `null` until
`TURNSTILE_SITE_KEY` is set. Render no widget when it is `null`.
`turnstile.required` mirrors `REQUIRE_TURNSTILE`: when it is `true`, a request
without a token is rejected, so the submit button should refuse to fire until
the widget has produced one. When it is `false`, send the token if you have it
and submit anyway if you do not.

Both fields exist so the frontend never keeps a second copy of a key that can
be rotated in the Cloudflare dashboard.
