---
updated: 2026-08-03
owner: backend
---

# Environment

Every binding, var and secret Radar reads. The code contract is
`backend/src/env.ts`; if you add something there, add it here in the same commit.

**No values in this file, ever.** Names, purposes and where they are set — that
is all.

## Bindings

| Binding | Type | Production | Beta |
|---|---|---|---|
| `DB` | D1 | `radar-db` (`cfebb7c8-e210-4f1b-95f5-941ef00a0271`) | `radar-db-beta` — **not created yet** |
| `ASSETS` | Static assets | `./frontend` | `./frontend` |
| `SELF` | Service binding → this same Worker | `hacktheworld-radar` | `hacktheworld-radar-beta` |
| `EMAIL` | Cloudflare Email Sending | recipient hardcoded to `team@radar.hackthe.world` | not configured |

`SELF` exists for one reason: a Worker cannot fetch its own hostname. The
subrequest bypasses the Worker and goes to the origin, which on a Workers-only
domain does not exist, so it returns 522 — and Radar graded that error page.
Same-host scan requests go through the binding instead.

Beta cannot deploy until `radar-db-beta` exists and its id replaces the
placeholder in `wrangler.toml`:

```bash
npx wrangler d1 create radar-db-beta
# paste the id into [[env.beta.d1_databases]] → database_id
npm run db:migrate:beta
```

Binding names are identical across environments on purpose. Renaming one without
updating this file and `DEPLOYMENT.md` is how a deploy fails at 2am.

## Vars — not secret

| Var | Purpose | Production | Beta |
|---|---|---|---|
| `ENVIRONMENT` | Tags logs | `production` | `beta` |
| `PUBLIC_BASE_URL` | Report links, Clerk's `azp` check, and the host `SELF` routing matches on | `https://radar.hackthe.world` | the beta workers.dev URL |
| `REQUIRE_TURNSTILE` | `"true"` enforces Turnstile on guest scans, Plus reservations, and the sign-in gate | `"true"` | `"false"` |
| `CLERK_PUBLISHABLE_KEY` | Clerk key the frontend ships (`pk_…`). Not secret. | Cloudflare dashboard | same |
| `TURNSTILE_SITE_KEY` | Turnstile widget key (`0x…`). Public — the browser needs it. Served by `GET /api/catalogue`. | `wrangler.toml` | same widget or its own |
| `ADMIN_CLERK_USER_IDS` | Comma-separated Clerk user ids that may read `GET /api/stats` and open `/admin`. | `wrangler.toml` — **empty, see below** | empty |

**`ADMIN_CLERK_USER_IDS` empty means nobody.** That endpoint returns every
product metric plus every Plus reservation answer, so a deploy that loses the
var must hide the dashboard rather than publish it. It is not a secret — it is a
list of opaque ids and it grants nothing without a valid Clerk session — so it
lives in `wrangler.toml` and travels with the deploy.

It is currently empty because the production Clerk instance has no users; there
is no id to put in it yet. To fill it: sign in at `/account`, then open
`/admin`. The denial page prints the signed-in account's Clerk id, ready to
paste. Add it to `wrangler.toml` and push.

**`TURNSTILE_SITE_KEY` and `REQUIRE_TURNSTILE` move together.** Enforcement on
with no site key means the Worker rejects every guest scan for a missing token
while the frontend, having no key, renders no widget that could produce one.
Set the site key first, confirm the widget renders, then flip enforcement.

`PUBLIC_BASE_URL` is load-bearing in three places, not just cosmetic: report
links, the `azp` claim Radar accepts from Clerk, and deciding which host is
"self" for scanning.

`wrangler.toml` sets `keep_vars = true`, so deploys preserve extra plain-text
variables configured in the Cloudflare dashboard. Values declared in
`wrangler.toml` remain the source of truth for their own names.

## Secrets — `wrangler secret put`, never in git

| Secret | Required | Purpose | Where it comes from |
|---|---|---|---|
| `CLERK_SECRET_KEY` | yes for sign-in | Clerk Backend API key (`sk_…`). Fetches a user's email once per account; also fetches JWKS when `CLERK_JWT_KEY` is unset. At least this or `CLERK_JWT_KEY` is required for sign-in. | Clerk Dashboard → API keys |
| `CLERK_JWT_KEY` | optional | Clerk's JWT public key, PEM. When set, session verification is **networkless**. | Clerk Dashboard → API keys → Show JWT public key → PEM public key |
| `TURNSTILE_SECRET_KEY` | only when `REQUIRE_TURNSTILE="true"` | Server-side siteverify key | Cloudflare Dashboard → Turnstile |
| `QUOTA_BYPASS_TOKEN` | no — **temporary** | Presenting it in `X-Radar-Quota-Bypass` skips the daily scan limit. Any value you like. | You choose it. Remove before public launch. |

```bash
npx wrangler secret put CLERK_SECRET_KEY
npx wrangler secret put CLERK_JWT_KEY          # paste the whole PEM, BEGIN/END lines included
npx wrangler secret put QUOTA_BYPASS_TOKEN
npx wrangler secret put TURNSTILE_SECRET_KEY   # only if enforcing

# beta uses its own values
npx wrangler secret put CLERK_SECRET_KEY --env beta
```

There is **no** `SESSION_SECRET` any more. Radar signs no cookie and stores no
session — Clerk owns both. See `docs/DECISIONS/0006-clerk-owns-the-session.md`.

## Failure behaviour

Radar fails closed on missing configuration. None of these degrade silently.

| Missing | What happens |
|---|---|
| Both `CLERK_SECRET_KEY` and `CLERK_JWT_KEY` | Any request carrying a valid-looking Clerk token → 500. **Guest scanning is unaffected**, which is the part that does not need an account. |
| `CLERK_SECRET_KEY` while `CLERK_JWT_KEY` is set | Verification still works; new accounts have no cached email or name until the secret is restored. |
| `CLERK_JWT_KEY` | Nothing breaks. Verification falls back to fetching JWKS from Clerk once per isolate. |
| `TURNSTILE_SECRET_KEY` while `REQUIRE_TURNSTILE="true"` | Guest scans → 500. It refuses rather than skipping the check — an abuse control that fails open is worse than none. |
| `TURNSTILE_SITE_KEY` while `REQUIRE_TURNSTILE="true"` | Every guest scan, Plus reservation and sign-in → 403 `turnstile_failed`, with no widget on screen to solve. This is the one combination that locks the product out; see `docs/DECISIONS/0008`. |
| `TURNSTILE_SITE_KEY` while `REQUIRE_TURNSTILE="false"` | No widget renders, nothing is enforced. This is the safe default for an unconfigured environment; production is currently enabled. |
| `QUOTA_BYPASS_TOKEN` | The bypass is inert. Deleting this secret is how you turn the bypass off. |
| `SELF` | Scanning `radar.hackthe.world` reports a 522 error page instead of the real site. Every other target is fine. |
| `ADMIN_CLERK_USER_IDS` | `/api/stats` → 404 for everyone and `/admin` shows its denial page. Nothing else is affected; events keep recording. Fails closed on purpose. |
| `EMAIL` | New Plus reservations are still stored and visible in `/admin`, but no notification email is sent. The Worker logs `plus_reservation_email_unavailable`. |
| `DB` unreachable | `/api/health` → 503. Analytics degrade silently — events are dropped with a warning log and no request fails because of it. |

## Local development

Copy `.dev.vars.example` to `.dev.vars` (git-ignored) and fill it in.

```bash
npx wrangler d1 migrations apply radar-db --local
npm run dev
```

Scanning, reports, quota and the catalogue all work offline against local D1.
Sign-in needs a Clerk development instance. Copy `.dev.vars.example` so
`PUBLIC_BASE_URL=http://localhost:8787`; its origin is the only accepted `azp`.

## Still to configure

- [x] Set `CLERK_SECRET_KEY` and the `CLERK_PUBLISHABLE_KEY` var; intentionally omit optional `CLERK_JWT_KEY`
- [x] Set `QUOTA_BYPASS_TOKEN` (temporary)
- [x] Create the Turnstile widget and set `TURNSTILE_SECRET_KEY`
- [x] Render Turnstile in the frontend and submit its token — scan forms, Plus reservation, sign-in gate
- [x] `TURNSTILE_SITE_KEY` set and `REQUIRE_TURNSTILE` enabled — 2026-08-03
- [x] Clerk's own bot protection is on (Clerk dashboard → User & Authentication → Attack protection), enabled 2026-08-03. Radar cannot gate Clerk's hosted sign-up; only Clerk can. See `docs/DECISIONS/0008`.
- [x] Analytics live — migration `0003_analytics.sql` applied, events recording, `/admin` serving. 2026-08-03
- [ ] Set `ADMIN_CLERK_USER_IDS` — needs one account to exist first. Sign in, open `/admin`, copy the id it prints.
- [ ] Create `radar-db-beta` and fill in its id
