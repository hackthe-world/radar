---
updated: 2026-07-31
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
- Authentication is the `radar_session` cookie, set by the sign-in flow. Send credentials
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
| `unauthorized` | 401 | No valid session. Send the user to `/api/auth/start`. |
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
  "expiresAt": 1785000000,        // epoch seconds; null for Plus (permanent)
  "quota": { "used": 3, "limit": 5, "remaining": 2, "resetsAt": 1784995200 }
}
```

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
  "expiresAt": 1785000000,        // null = permanent
  "isOwner": true,                // the signed-in user ran this scan
  "permanent": false
}
```

`410 report_expired` once past `expiresAt`. Render that as "this link expired,
run a fresh scan", not as a 404.

---

## The ScanReport object

```jsonc
{
  "id": "k3mq7xd9",
  "engineVersion": "1.0.0",
  "target": { "input": "example.com", "url": "https://example.com/", "host": "example.com", "finalUrl": "https://example.com/" },
  "scannedAt": "2026-07-31T23:59:00.000Z",
  "durationMs": 3421,
  "score": { "base": 78, "baseMax": 100, "bonus": 5, "bonusMax": 5, "total": 83, "max": 105, "grade": "B" },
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

Sign-in is WorkOS AuthKit. Radar renders no sign-in form and never sees a
password.

### GET /api/auth/start

Redirects (302) to AuthKit. Link to it directly — no JavaScript needed.

| Query param | Notes |
|---|---|
| `returnTo` | Same-origin path to land on afterwards. Absolute URLs are rejected and replaced with `/`. |
| `screenHint` | `sign-in` (default) or `sign-up`. |
| `email` | Prefills the address field. |

```html
<a href="/api/auth/start?returnTo=/dashboard">Sign in</a>
```

To attach guest scans to the new account, put their ids in the return path:
`?returnTo=/scan/k3mq7xd9%3Fclaim%3Dk3mq7xd9,p8xw2ab1`.

### GET /api/auth/callback

AuthKit redirects here. The Worker exchanges the code, opens a session, and
302s to `returnTo`. The frontend never calls this itself.

On failure it redirects to `/?authError=<reason>` — `provider_error`,
`invalid_callback`, `state_mismatch`, `expired_code`, `signin_failed`. Render a
short message and a retry link; do not show the raw code.

### POST /api/auth/signout

Ends the Radar session and revokes the WorkOS one.

```jsonc
{ "signedOut": true, "logoutUrl": "https://api.workos.com/user_management/sessions/logout?…" }
```

If `logoutUrl` is present, navigate to it to finish global sign-out. If it is
`null`, the user is already fully signed out.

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
    "scansPerDay": 10, "reportTtlHours": 48, "savedSites": 3, "scanHistory": 10,
    "detailedEvidence": false, "remediationGuidance": false,
    "advancedDiscovery": false, "exports": false
  },
  "quota": { "used": 2, "limit": 10, "remaining": 8, "resetsAt": 1784995200 },
  "recentScans": [{ "id": "…", "targetHost": "example.com", "score": 83, "grade": "B", "createdAt": 1784900000, "expiresAt": 1785000000 }],
  "savedSites": [{ "id": "…", "host": "example.com", "label": null, "createdAt": 1784000000 }]
}
```

Drive the UI from `capabilities`, not from the plan name. When Plus limits
change, the frontend needs no edit.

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

### GET /api/plus/status

```jsonc
{ "seats": 25, "reserved": 7, "remaining": 18, "open": true }
```

Real numbers. Do not invent scarcity the backend is not reporting.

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
  "scoring": {
    "baseMax": 100, "bonusMax": 5, "max": 105,
    "checks": [{ "id": "https_enabled", "points": 5 }, …],
    "bonusCheck": { "id": "permissions_policy", "points": 5 },
    "grades": [{ "grade": "S+", "min": 101, "max": 105 }, …]
  },
  "plans": [{ "plan": "guest", "capabilities": { … } }, …]
}
```
