---
updated: 2026-07-31
owner: backend
---

# Gotchas

Append-only. Newest at the top. Format:

```
## [YYYY-MM-DD] severity: one-line symptom
**Cause:** …
**Fix:** …
```

Incidents live here too, distinguished by their `severity`. There is no separate
incident log to keep in sync.

Severities: `critical` (data loss, outage, security), `high` (feature broken in
production), `medium` (works but wrong), `low` (papercut), `note` (a landmine
nobody has stepped on yet).

---

## [2026-08-01] medium: Radar cannot scan its own hostname
**Cause:** a Worker fetching a URL on its own route loops back into itself.
Cloudflare terminates it and returns **HTTP 522 with a `text/plain` body**, so
the scan grades an error page. The first production self-scan reported 39/F for
a site that was serving fine.
**Fix:** partially mitigated — a 5xx response now adds a note to `meta.notes`
saying the findings describe an error page, so the report is honest instead of
confidently wrong. It cannot be fixed properly from inside the Worker.
**Consequence for dogfooding:** `docs/SPEC/QUALITY.md` says Radar must score A or
better on its own scan. That check has to be run from **outside** the Worker —
an external HTTP client, or a second Worker on a different route. Do not use
`POST /api/scan` against `radar.hackthe.world` and believe the answer.

## [2026-08-01] high: `/api/health` reported "ok" against a schema-less database
**Cause:** the check was `SELECT 1`, which succeeds on an empty D1 database.
After the first production deploy, migrations had not run — health said
`database: "ok"` while every scan returned a 500.
**Fix:** health now queries a real table and distinguishes `schema_missing`
from `unreachable`. If you add a health check anywhere, make it exercise the
thing it claims to prove.

## [2026-07-31] note: an unreachable site used to score 30 points
**Cause:** `checkCookies` returned `not_applicable` with full marks when no
cookies were seen, and `checkRedirectChain` scored a short chain as safe. Both
are trivially true of a domain that never responded, so a non-existent host
collected 15 + 5 points, plus CORS and the http redirect.
**Fix:** both checks now return 0 when `context.https.reachable` is false.
Guarded by `tests/unit/scoring.test.ts` → "awards no points for checks it could
not actually perform". If you add a check whose *absence of evidence* reads as a
pass, it needs the same guard.

## [2026-07-31] note: DNS rebinding is not fully closed
**Cause:** `parseScanTarget` blocks private IPs and internal hostnames, and
`follow()` re-validates every redirect hop. But a *public* hostname can resolve
to a private address after validation, and Workers' `fetch` does not expose the
resolved IP, so there is nowhere to re-check.
**Fix:** not fully fixable in this runtime. Mitigated by the fact that Workers
egress carries no privileged network position — there is no internal network for
a rebind to reach. If Radar ever runs scans from anywhere with network adjacency
to internal services, this becomes critical immediately.

## [2026-07-31] note: `getSetCookie()` is required, `get('set-cookie')` is a trap
**Cause:** Multiple `Set-Cookie` headers are joined with commas by
`Headers.get()`, and cookie `Expires` values contain commas. Splitting the
joined string corrupts every cookie after the first.
**Fix:** `collect.ts` uses `Headers.getSetCookie()`, which preserves each header
separately, and falls back to a single-element array. Never split a joined
`set-cookie` string.

## [2026-07-31] note: rotating `SESSION_SECRET` signs everyone out
**Cause:** `sessions.id` is the HMAC of the cookie token under `SESSION_SECRET`.
A new key makes every existing row unreachable.
**Fix:** intended behaviour, and the right emergency response to a suspected
session leak. Just know it before you rotate casually.

## [2026-07-31] note: `PUBLIC_BASE_URL` must match the WorkOS redirect URI exactly
**Cause:** the callback URI is built as `${PUBLIC_BASE_URL}/api/auth/callback`.
WorkOS compares registered redirect URIs by exact string — a trailing slash, or
`www.`, is a mismatch.
**Fix:** if sign-in fails with `invalid_callback` and nothing in the code
changed, compare the var against the WorkOS dashboard character by character.

## [2026-07-31] note: quota is D1, not KV, and that is deliberate
**Cause:** KV is eventually consistent. A guest firing 20 parallel scans against
a KV counter would get well past the 5/day limit.
**Fix:** `scan_quota` is a D1 UPSERT that increments and returns in one
statement, then rejects if the result exceeds the limit. Do not "optimise" this
to KV.
