---
updated: 2026-08-01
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

## [2026-08-02] critical: production served a branch nobody had merged
**Cause:** Cloudflare Workers Builds has **two** triggers, and only one of them
is the one everybody thinks about. "Deploy default branch" watches `master`;
**"Deploy non-production branches" watches `*`** and deploys to the *same
production Worker*. So the last push to any branch wins.

`origin/master` was six commits behind local `master` and the live Worker was
running `origin/claude/frontend-radar` — a pre-Clerk backend with a newer
frontend. `GET /api/catalogue` had no `clerk` field at all, so ClerkJS never
initialised and every sign-in silently did nothing. The obvious hypotheses
(wrong keys, wrong domain, `azp` mismatch) were all wrong: the Clerk code had
simply never been deployed.

**Fix:** push `master`. Then, in Workers Builds settings, either turn off the
non-production-branch trigger or point it at a separate Worker. Until that is
done, **any** branch push silently replaces production.

**How to tell in ten seconds**, before theorising about anything else:
```bash
git rev-parse HEAD origin/master     # do these match?
curl -s https://radar.hackthe.world/api/catalogue | head -c 200
```
If the deployed response is missing a field that exists in the code you are
reading, stop debugging the feature and go and look at what is deployed.

## [2026-08-02] critical: the whole public site sat behind Cloudflare Access
**Cause:** a Zero Trust Access application named "HackTheWorld RADAR" covered
`radar.hackthe.world`. Every request — the homepage *and* `/api/*` — returned a
Cloudflare Access sign-in page with HTTP 200, to everybody except accounts in
the Access policy.

It is invisible from a browser that already holds an Access session, which is
every browser the owner uses. It shows up instantly from anything else:

```bash
curl -sI https://radar.hackthe.world/api/health | grep -i cf-access-domain
```

**Fix:** remove or bypass the Access application for the public paths. Keep it
only if the site is meant to be private.

**Note:** the API returning HTTP 200 with an HTML sign-in body is what makes this
nasty — a health check that only asserts `200` passes happily while the product
is unreachable. Assert on the body, not the status.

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

## [2026-08-01] note: `PUBLIC_BASE_URL` is checked against Clerk's `azp` claim
**Cause:** one Clerk instance can serve several apps, so Radar rejects any token
whose `azp` is not one of its own origins. `PUBLIC_BASE_URL` supplies that list.
**Fix:** if every signed-in request resolves to a guest and nothing in the code
changed, compare `PUBLIC_BASE_URL` against the origin the browser is actually on.
A `www.` prefix or a stray trailing slash is enough to reject everything.
The same var also decides which host is "self" for scanning, so getting it wrong
breaks two unrelated-looking things at once.

## [2026-08-01] note: superseded — the old WorkOS session notes
**Cause:** Radar used to sign its own session cookie under `SESSION_SECRET`, and
rotating it signed everyone out.
**Fix:** no longer applicable. Clerk owns sessions; Radar signs nothing and has
no `SESSION_SECRET`. Kept as a marker so an agent working from stale context does
not go looking for a secret that was deliberately removed. See
`docs/DECISIONS/0006-clerk-owns-the-session.md`.

## [2026-07-31] note: quota is D1, not KV, and that is deliberate
**Cause:** KV is eventually consistent. A guest firing 20 parallel scans against
a KV counter would get well past the 5/day limit.
**Fix:** `scan_quota` is a D1 UPSERT that increments and returns in one
statement, then rejects if the result exceeds the limit. Do not "optimise" this
to KV.
