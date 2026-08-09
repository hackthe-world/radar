---
updated: 2026-08-02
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

## [2026-08-09] critical: a hand deploy fused production into staging and took the site down for three days

`radar.hackthe.world` stopped serving on **2026-08-06** and was still down when
it was noticed on **2026-08-09**. Nothing alerted. The last real production scan
landed at 2026-08-06T20:04:48Z; the bad deploys ran between 20:44 and 21:15Z the
same day; five scans went into `radar-db-staging` before the hostname went dark
at ~21:00Z, and after that there was no traffic at all to notice.

Three days of silence is the finding. A deploy pipeline that can put a Worker
into a state where the site answers nothing, and nobody learns about it until
somebody happens to open the page, is not a deploy pipeline — see the canary
note at the end of this entry.

The cause was not DNS.

A hand deploy landed **staging's environment under production's name**. The
`hacktheworld-radar` Worker came back with `ENVIRONMENT=staging`,
`PUBLIC_BASE_URL` pointing at staging, its `DB` binding swapped to
`radar-db-staging`, its `SELF` service binding pointing at the *staging*
Worker, and `staging.radar.hackthe.world` attached to it as a custom domain.
`radar.hackthe.world` was left with no custom domain at all, which is why the
site went dark — and the only reason real users did not spend the afternoon
writing scans into the staging database. `radar-db` (98 scans) was never
touched; five scans landed in `radar-db-staging` instead.

**Three things hid it.**

`keep_vars = true` preserved the production-only vars, so `CLERK_PUBLISHABLE_KEY`
and `TURNSTILE_SITE_KEY` were still sitting there and the Worker looked
correctly configured at a glance. The wildcard `A *.hackthe.world` in the zone
looks like it should cover the hostname, but RFC 4592 says a wildcard does not
apply to a name that already exists as a node — and `radar.hackthe.world` has MX
and TXT records from the mail setup, so it resolves to NODATA for A/AAAA. The
comment in `wrangler.toml` claiming "the zone already has a proxied
`*.hackthe.world` record, so this route attaches without creating DNS" was
therefore wrong for this hostname specifically, and had been wrong the whole
time. And `wrangler deploy` with several environments defined warns that no
target was named and then deploys the top level regardless — a warning nobody
reads at the bottom of a successful deploy.

**Fixed by** removing the `[env.beta]` block entirely (`beta` naming both a
branch and an environment is how the wires got crossed), routing every hand
deploy through `npm run deploy:production` / `npm run deploy:staging` which
refuse to run from the wrong branch, and passing `--env=` explicitly for
production so the empty environment is stated rather than implied.

**If it happens again:** the tell is `env.SELF` or `env.DB` on one Worker
naming the other. Check with
`GET /accounts/{id}/workers/scripts/{name}/settings` — not the dashboard
overview, which does not show binding targets. A reattached custom domain in
front of a Worker that is still misconfigured answers **522 or 530**, not a
Radar page: the request reaches the edge, finds no Worker actually bound, and
falls through to an origin that does not exist.

**Still open:** nothing watches production. The three-day gap was not a slow
diagnosis, it was an absent signal. One scheduled request to
`https://radar.hackthe.world/api/health` that alerts on a non-200 would have
turned this into a twenty-minute incident.

## [2026-08-06] medium: every Turnstile failure blamed the visitor's browser
**Cause:** `mountTurnstile`'s `error-callback` took no argument and threw
Cloudflare's error code away. Every failure then fell through the same path —
no token, nine seconds of polling in `awaitTurnstileToken`, one hardcoded
message telling the visitor an extension or network filter was probably at
fault. A site key whose allowed-domains list is missing the hostname (`110200`)
is **our** misconfiguration and fails instantly; it produced the identical wait
and the identical accusation, so the one class of failure we could actually fix
was indistinguishable from the class we cannot.
**Fix:** keep the code. `classifyTurnstileError` sorts codes into `config`
(ours), `clock`, `browser` and `environment` (theirs); `turnstileFailureMessage`
says which, and always prints the code. Config-class errors are fatal, so
`awaitTurnstileToken` stops polling instead of burning the full timeout on a
verdict that is already decided.
**Note:** when no code arrives at all the old copy still stands — that case is
genuinely ambiguous and a guess would be worse than admitting it.

## [2026-08-06] note: Cloudflare injects an inline script that Radar's own CSP blocks
**Cause:** with JavaScript Detections (or Bot Fight Mode) enabled on the zone,
Cloudflare rewrites the HTML **after** the Worker has run and appends an inline
`window.__CF$cv$params` bootstrap for `/cdn-cgi/challenge-platform/`. Radar's
`script-src` carries no `'unsafe-inline'` and no nonce, so the browser refuses
it and logs a CSP violation on every page load of a website whose entire
product is grading other people's CSPs.
**Fix:** not a code fix — the tag is injected past the Worker, so nothing in
this repo can nonce it, and `'unsafe-inline'` would cost Radar points on its own
scan. Turn the injection off: Cloudflare dashboard → Security → Bots →
**JavaScript Detections** off (and Bot Fight Mode, if on). It is redundant here
anyway; Radar runs Turnstile on the surfaces that need a bot check.
**Note:** this does **not** break Turnstile. The widget runs in an iframe from
`challenges.cloudflare.com` under that document's own CSP, not the parent's.
It was ruled out as the cause of the 2026-08-06 verification failures above.

## [2026-08-05] high: Radar graded a bot wall 44/105 and said nothing
**Cause:** `www.amazon.com` answers Radar with **HTTP 202 and an empty body** —
CloudFront bot mitigation. The fetch *succeeded*, so the `https.reachable` guard
added on 2026-07-31 did not fire. Every header check then failed for want of
headers a stub never carries, and the checks that pass on an **absence** of
evidence awarded full marks: `cookies` 15/15 and `mixed_content` 10/10, **25
points for a response containing nothing**. `meta.notes` was empty because the
only status warning fired on `>= 500`, so a 202 sailed straight through.
**Fix:** `ScanReport.outcome`. A grade is a claim about a website, and Radar
makes none when it never received one — no grade, no tallies, and no score card.
See `DECISIONS/0010-no-grade-without-a-page.md`.
**Note:** the wall only triggers from Cloudflare's IP ranges. From a residential
IP the same scan gets a real 200 page, so **this cannot be reproduced with
`wrangler dev` locally**. Use a host whose root is genuinely not a page —
`fonts.gstatic.com` returns 404 — to exercise the path.

## [2026-08-05] medium: `wrangler dev` served three-day-old code on port 8787
**Cause:** orphaned `workerd` processes from previous sessions kept the port.
Five stale `wrangler` supervisors were alive, the oldest from three days
earlier, and each respawned its `workerd` child when killed alone. A new
`wrangler dev` could not bind, so every request was answered by whichever zombie
held the port — running old code with old vars.

This is what made local dev look like it was ignoring configuration: `.dev.vars`
appeared not to override `ENVIRONMENT`, so `http://localhost` redirect-looped to
https. `.dev.vars` was working the whole time; nothing was reading it.
**Fix:** kill the supervisors *before* the children, then restart.
```bash
# parents first — killing workerd alone just gets it respawned
powershell -c "Get-CimInstance Win32_Process -Filter \"Name='workerd.exe'\" | Select -Expand ParentProcessId -Unique | ForEach { Stop-Process -Id \$_ -Force }"
powershell -c "Get-Process workerd -EA SilentlyContinue | Stop-Process -Force"
```
**Tell in ten seconds:** `curl -s localhost:8787/api/health` — if `environment`
is not `development`, you are talking to a zombie, not to your build.

## [2026-08-03] high: Clerk issued a session but Radar still returned 401
**Cause:** Clerk's custom-domain session was available through
`Clerk.session.getToken()`, but frontend API calls relied only on the browser
attaching a same-origin `__session` cookie. It did not, so Radar received no
token and treated the signed-in visitor as a guest. The sign-in gate also kept
the already-consumed Turnstile token, making the second attempt fail as expired.
**Fix:** attach Clerk's current token as `Authorization: Bearer` on API calls,
wait for the Turnstile handle before using it, reset successful challenges, and
refresh `/account` when Clerk reports a signed-in user. Pass a `Date` into
`resolveActor` so the type boundary prevents seconds being mistaken for
milliseconds during JWT claim validation.

## [2026-08-02] high: security headers shipped, deployed, and did nothing
**Cause:** `run_worker_first = ["/api/*"]` in `wrangler.toml`. With a **path
list**, only those paths invoke the Worker; every other request is answered by
the asset layer directly and `backend/src/index.ts` never runs. So the code that
adds Radar's security headers to asset responses was never on the path of an
asset response. The headers existed, had passing tests, and deployed cleanly —
and no HTML response ever carried one. Radar kept scoring 40/F on itself with
the fix already live.
**Fix:** `run_worker_first = true`, so every request goes through the Worker and
`env.ASSETS.fetch()` is what talks to the asset layer. Costs one Worker
invocation per asset; for a site this size that is nothing.
**Corollary:** if you ever need per-path Worker routing back, remember that
anything the Worker is solely responsible for — headers, redirects, logging —
silently stops applying to every path not in the list.

## [2026-08-02] note: Cloudflare Access sets its own CSP, which fakes out header checks
**Cause:** while verifying the fix above, a header probe from outside the
browser reported `Content-Security-Policy: PRESENT` and looked like a success.
It was Cloudflare Access's **sign-in page** setting its own CSP
(`frame-ancestors 'none'; connect-src 'self' …`). The Worker's policy was still
absent.
**Fix:** verify security headers from a session that actually reaches the app,
and assert on a value only Radar would send — `upgrade-insecure-requests`, or
the Clerk origin in `script-src`. "A CSP header exists" proves nothing while
anything sits in front of the Worker.

## [2026-08-02] critical: adding a secret in the dashboard deployed a feature branch
**Cause:** two safe-looking things combined into an unsafe one.

1. Workers Builds uploads a **preview version** for every non-`master` branch
   push. This is correct and harmless on its own — a version is uploaded, not
   deployed, and no traffic reaches it.
2. Adding a secret or a plain-text variable **in the Cloudflare dashboard
   promotes the most recently uploaded version to production.** It has to
   create a new version to carry the new binding, and it builds that version
   from the latest upload — which was a feature branch, not `master`.

So setting `CLERK_SECRET_KEY` and `CLERK_PUBLISHABLE_KEY` in the dashboard on
2026-08-02 at 00:43 and 00:44 shipped `claude/frontend-radar` to production: the
new Astro frontend on top of a pre-Clerk backend. `GET /api/catalogue` had no
`clerk` field at all, so ClerkJS never initialised and sign-in silently did
nothing. Every plausible theory — wrong keys, wrong Clerk domain, `azp`
mismatch — was wrong. The Clerk code had never been deployed.

Meanwhile `origin/master` sat six commits behind local `master`, so nothing
looked amiss in the repo either.

**Fix:** push `master`, which deploys the intended code and supersedes the
promoted preview.

**Rule:** set secrets with `npx wrangler secret put`, not the dashboard. It
attaches the secret to the current deployment instead of promoting whatever
version happened to be uploaded last. If you do use the dashboard, push `master`
straight afterwards and check what is actually live.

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

## [2026-08-01] medium: Radar cannot scan its own hostname — RESOLVED 2026-08-02
**Cause:** a Worker fetching a URL on its own route loops back into itself.
Cloudflare terminates it and returns **HTTP 522 with a `text/plain` body**, so
the scan grades an error page. The first production self-scan reported 39/F for
a site that was serving fine.
**Fix:** a service binding pointing at this same Worker (`SELF` in
`wrangler.toml`). `scanner/fetcher.ts` routes any target on
`PUBLIC_BASE_URL`'s host through it instead of the network. Verified in
production 2026-08-02: `radar.hackthe.world` scans clean at **100/105, grade S**.
**Residual, and it is permanent:** the binding reaches the Worker directly, so
the Cloudflare edge is not in the path. Anything the edge adds is invisible to a
self-scan — which costs the `http_to_https` 5 points, since the http→https
redirect happens at the edge. `meta.notes` says so on every self-scan. A
self-scan is therefore a floor on Radar's real score, never a ceiling.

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
