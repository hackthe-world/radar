---
updated: 2026-08-01
owner: backend
---

# Architecture

**ONE deploy, ONE `wrangler.toml`. `frontend/` = ASSETS binding, `backend/` = Worker.
NO Pages project exists. If you think there is one, your context is stale.**

That line is first on purpose. Every wrong assumption an agent has made about
this repo starts with imagining a second deployable.

## Shape

```
                     radar.hackthe.world
                             │
                  ┌──────────▼──────────┐
                  │  hacktheworld-radar │   one Worker, one deploy
                  │  (backend/src)      │
                  └──────────┬──────────┘
             /api/*          │          everything else
        ┌───────────────────┴──────────────────┐
        ▼                                      ▼
   route handlers                        ASSETS binding
        │                                (frontend/, static)
        ├─► scanner/  ─► outbound fetch to the scan target
        ├─► data/     ─► D1 (radar-db)
        ├─► lib/clerk.ts    ─► api.clerk.com
        └─► lib/turnstile.ts ─► challenges.cloudflare.com
```

`run_worker_first = ["/api/*"]` in `wrangler.toml` sends API paths to the Worker
before the asset lookup. Everything else hits static assets first and falls back
to `index.html` (`not_found_handling: "single-page-application"`), so client-side
routing works.

## Why one Worker and not the service-binding split

The Engineering OS default is `frontend Worker → service binding → internal
backend Worker`, so the backend has no public surface. Radar does not follow it,
deliberately — see `docs/DECISIONS/0001-single-worker-deploy.md`. In short: the
scan API *is* the public product, guests use it without an account, and a private
backend behind a public proxy would add a hop and a second deploy to protect an
API that is public by design.

The public surface is therefore minimal by construction: 13 routes, all under
`/api/`, all listed in `docs/SPEC/API.md`, all validated at the boundary.

## Directory map

```
backend/src/
  index.ts          entry point + routing table
  router.ts         pattern router (no dependency; the table is 13 entries)
  auth.ts           resolveActor / requireUser — the only way a route learns who is asking
  env.ts            the complete binding + var + secret contract
  plans.ts          plan capabilities. THE source of truth for every limit.

  scanner/
    target.ts       SSRF boundary. Read this before touching anything here.
    fetcher.ts      all outbound HTTP: timeouts, body caps, redirect following
    collect.ts      observation phase — every network request one scan makes
    context.ts      ScanContext: what one scan observed
    html.ts         tolerant HTML extraction (regex, not a DOM parse — see the file)
    csp.ts          CSP parsing + strength scoring
    checks/         one file per category; every check is a pure function of ScanContext
    scoring.ts      the point budget and grade bands. assertScoringIntegrity guards it.
    technology.ts   conservative fingerprinting from public responses
    redact.ts       plan-based report redaction, applied on read
    index.ts        orchestration + ENGINE_VERSION

  data/             one module per table. Routes never write SQL.
  lib/              errors, http, validate, crypto, cookies, log, clerk, turnstile
  routes/           one module per surface

backend/migrations/ D1 migrations, applied by `npm run db:migrate`
frontend/           static assets served via ASSETS
tests/unit/         pure-function tests: scoring, SSRF, checks, plans, routing
scripts/            the enforcement teeth — see DEPLOYMENT.md
```

## The scan pipeline

Observation and judgement are separate, and that separation is load-bearing.

1. **Validate** (`target.ts`) — normalise, then reject internal hosts, private
   IPs, non-standard ports, credentials in the URL. Throws before any quota is
   spent.
2. **Observe** (`collect.ts`) — up to 12 bounded requests: the http probe, the
   https redirect chain, a CORS probe, `security.txt`, and up to 3 directory
   probes derived from asset paths the page itself references.
3. **Check** (`checks/`) — 18 pure functions of the resulting `ScanContext`.
   None of them fetch.
4. **Score** (`scoring.ts`) — 100-point base, 5-point bonus, grade band.
5. **Store** — the complete report goes to D1.
6. **Redact** (`redact.ts`) — cut down for the caller's plan, on the way out.

Because checks are pure, every one is tested from a literal `ScanContext` with no
fixture server. That is why `tests/unit/checks.test.ts` can cover nonce-protected
CSP, `SameSite=None` without `Secure`, and reflected CORS origins in
milliseconds.

Redaction happens **on read, never on write**. The stored report is always
complete, so upgrading to Plus retroactively reveals detail on scans already run.

## Data

D1 `radar-db` (`cfebb7c8-e210-4f1b-95f5-941ef00a0271`). Schema in
`backend/migrations/0001_init.sql`.

| Table | Holds |
|---|---|
| `users` | Radar's projection of a Clerk identity. `clerk_user_id` is the join key. |
| `scans` | Full report JSON + score + expiry. |
| `scan_quota` | `(subject_key, day) → used`. Atomic UPSERT. |
| `saved_sites` | Per-user saved hosts. |
| `plus_reservations` | Early-access waiting list. |

Quota lives in D1 rather than KV on purpose: KV's eventual consistency would let
a guest run well past 5 scans by firing them in parallel. The counter increments
first and rejects if the result exceeds the limit, so there is no read-then-write
race.

## Identity

Clerk owns identity **and the session**. Radar owns entitlement.

ClerkJS sets a `__session` cookie on this origin containing a short-lived JWT.
Radar verifies it on every request — networkless when `CLERK_JWT_KEY` is set,
otherwise against a JWKS cached per isolate — and maps `sub` to a local `users`
row.

There is no sessions table, no cookie Radar signs, and no auth endpoint. An
invalid token is treated as no token, so a stale tab still gets a guest scan
rather than a 401. See `docs/DECISIONS/0006-clerk-owns-the-session.md`.

## Scanning ourselves

A Worker cannot fetch its own hostname. The subrequest bypasses the Worker and
goes to the origin, which on a Workers-only domain does not exist, so it returns
522 — and Radar graded that error page as the site.

The `SELF` service binding fixes it: when a target's host matches
`PUBLIC_BASE_URL`, `fetcher.ts` routes through the binding instead of the
network. The report says so in `meta.notes`, because headers added at the
Cloudflare edge rather than by the application are not visible that way.

## What is deliberately absent

- **Billing.** Plus is a reservation list. See `docs/DECISIONS/0004-plus-launches-as-early-access.md`.
- **A queue.** Scans are synchronous. At launch volume the added moving parts cost more than they save; revisit when p95 scan time or Worker CPU limits say so.
- **KV and R2.** Nothing needs them yet. Adding a binding "for later" is a binding someone has to reason about now.
- **TLS certificate inspection.** Workers' `fetch` does not expose the peer certificate, so this needs an external service. It is a Plus feature and not built.
