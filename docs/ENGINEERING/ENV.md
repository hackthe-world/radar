---
updated: 2026-07-31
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

Beta cannot deploy until `radar-db-beta` exists and its id replaces the
placeholder in `wrangler.toml`:

```bash
npx wrangler d1 create radar-db-beta
# paste the id into [[env.beta.d1_databases]] → database_id
npm run db:migrate:beta
```

Binding names are identical across environments on purpose. Renaming one without
updating this file and `DEPLOYMENT.md` is how a deploy fails at 2am.

## Vars — `wrangler.toml`, not secret

| Var | Purpose | Production | Beta |
|---|---|---|---|
| `ENVIRONMENT` | Tags logs, decides cookie strictness | `production` | `beta` |
| `PUBLIC_BASE_URL` | Origin used to build report links and the WorkOS redirect URI | `https://radar.hackthe.world` | the beta workers.dev URL |
| `REQUIRE_TURNSTILE` | `"true"` enforces Turnstile on guest scans and reservations | `"false"` | `"false"` |

`PUBLIC_BASE_URL` is not cosmetic: `${PUBLIC_BASE_URL}/api/auth/callback` must
match a redirect URI registered in the WorkOS dashboard exactly, or sign-in
fails with `invalid_callback`.

## Secrets — `wrangler secret put`, never in git

| Secret | Required | Purpose | Where it comes from |
|---|---|---|---|
| `SESSION_SECRET` | **yes** | HMAC key for session-token hashing. Min 32 chars. | Generate: `openssl rand -base64 32` |
| `WORKOS_API_KEY` | yes, for sign-in | WorkOS API key (`sk_…`). Also the client secret on token exchange. | WorkOS dashboard → API keys |
| `WORKOS_CLIENT_ID` | yes, for sign-in | AuthKit client id (`client_…`). Not secret, stored here for tidiness. | WorkOS dashboard → AuthKit |
| `TURNSTILE_SECRET_KEY` | only when `REQUIRE_TURNSTILE="true"` | Server-side siteverify key | Cloudflare dashboard → Turnstile |

```bash
npx wrangler secret put SESSION_SECRET
npx wrangler secret put WORKOS_API_KEY
npx wrangler secret put WORKOS_CLIENT_ID
npx wrangler secret put TURNSTILE_SECRET_KEY      # only if enforcing

# beta uses its own values
npx wrangler secret put SESSION_SECRET --env beta
```

**Rotating `SESSION_SECRET` signs everyone out.** Session rows are keyed by the
HMAC of the cookie token, so a new key makes every existing row unreachable.
That is the correct emergency response to a suspected session leak; it is a bad
surprise otherwise.

## Failure behaviour

Radar fails closed on missing configuration. None of these degrade silently.

| Missing | What happens |
|---|---|
| `SESSION_SECRET` | Any request carrying a session cookie → 500 "Sign-in is temporarily unavailable." Guest scans still work. |
| `WORKOS_API_KEY` / `WORKOS_CLIENT_ID` | `/api/auth/start` → 500. Scanning is unaffected. |
| `TURNSTILE_SECRET_KEY` while `REQUIRE_TURNSTILE="true"` | Guest scans → 500. It refuses rather than skipping the check — an abuse control that fails open is worse than none. |
| `DB` unreachable | `/api/health` → 503 with `database: "unreachable"`. |

## Local development

Copy `.dev.vars.example` to `.dev.vars` (git-ignored) and fill it in.

```bash
npx wrangler d1 migrations apply radar-db --local
npm run dev
```

Scanning, reports, quota and the catalogue all work offline against local D1.
Sign-in needs `http://localhost:8787/api/auth/callback` registered as a WorkOS
redirect URI.

## Still to configure

- [ ] Create the Turnstile widget (`radar.hackthe.world`), set `TURNSTILE_SECRET_KEY`, hand the sitekey to the frontend, then flip `REQUIRE_TURNSTILE` to `"true"`
- [ ] Register `https://radar.hackthe.world/api/auth/callback` in WorkOS
- [ ] Create `radar-db-beta` and fill in its id
