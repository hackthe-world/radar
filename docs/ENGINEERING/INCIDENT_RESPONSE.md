---
updated: 2026-08-01
owner: backend
---

# Incident response

Technical steps only. Customer comms templates live in Notion.

Every incident gets a `GOTCHAS.md` entry with a severity when it is over. There
is no separate incident log to keep in sync.

## First move, always

```bash
curl -s https://radar.hackthe.world/api/health
```

`{"status":"ok","database":"ok"}` means the Worker is up and D1 answers. If that
is fine, the problem is narrower than "the site is down" and you can stop
looking at infrastructure.

Then Cloudflare dashboard → Workers → `hacktheworld-radar` → Logs. Every line is
JSON with `requestId`, `event`, `route`. Filter on `level:"error"`.

**Default assumption: the code is responsible.** Check routing, bindings, env
usage, validation, D1 queries and edge-runtime compatibility before blaming the
platform.

## Site down after a deploy

1. Revert on `master` and push — the build redeploys the previous state.
   ```bash
   git revert <sha> && git push origin master
   ```
2. If the build queue is slow, roll back in the dashboard (Deployments → previous
   version), then revert the commit anyway or the next push re-deploys the break.
3. Add a `GOTCHAS.md` entry.

## `health` reports `database: unreachable`

Almost always one of:

- The migration was never applied → `npm run db:migrate`
- `database_id` in `wrangler.toml` does not match a real D1 database
- Genuine D1 incident → check the Cloudflare status page

Scanning still returns reports while D1 is down, but nothing persists and quota
cannot be enforced. If D1 is out for more than a few minutes, take the scan form
down rather than serving scans nobody can share.

## Nobody can sign in

Scanning is unaffected — guests never touch Clerk. Work through:

1. Is at least one of `CLERK_SECRET_KEY` or `CLERK_JWT_KEY` set? With neither,
   any valid-looking token 500s. The secret is still needed to cache profile
   email and name.
2. Does `PUBLIC_BASE_URL` match the origin the browser is actually on? Clerk's `azp` claim is checked against it, so a mismatch rejects every token. This is the most likely cause.
3. If `CLERK_JWT_KEY` is set, did Clerk rotate its signing key? A rotated key
   makes every signature fail. Unset `CLERK_JWT_KEY` to fall back to JWKS via
   `CLERK_SECRET_KEY`, then paste the new PEM.
4. Is the Clerk instance the frontend uses the same one the secret key belongs to? A `pk_test_` frontend against an `sk_live_` backend fails every time.
5. Clerk status page.

Signed-in users do not lose access during a brief Clerk outage as long as
`CLERK_JWT_KEY` is set — verification is networkless.

## Suspected session compromise

Radar owns no sessions, so the lever is Clerk's: revoke the session, or all of a
user's sessions, from the Clerk dashboard. It takes effect as soon as the current
short-lived token expires.

If Clerk's signing key itself is suspected, rotate it in Clerk, then update
`CLERK_JWT_KEY` — or unset it, so verification falls back to JWKS and picks up
the new key automatically.

## Radar is being abused as a scanning proxy

Symptom: scan volume far above normal, many distinct targets, one or few source
IPs.

1. Turn Turnstile on — set `TURNSTILE_SECRET_KEY`, flip `REQUIRE_TURNSTILE` to `"true"`, push. This is the intended lever.
2. Block the source at the Cloudflare WAF for immediate relief.
3. If a target is being scanned repeatedly on purpose, that is harassment, not load — block it at the WAF and record it in `GOTCHAS.md`.

Radar only sends GET and HEAD and never brute-forces paths, so it cannot be used
to change state on a target. The realistic abuse is reconnaissance volume.

## Data loss in D1

D1 supports time-travel restore to any point in the last 30 days.

```bash
npx wrangler d1 time-travel info radar-db
npx wrangler d1 time-travel restore radar-db --timestamp <ISO8601>
```

**Restoring is destructive** — it replaces current state. Export first:

```bash
npx wrangler d1 export radar-db --output ./backup.sql --remote
```

This is a human-owner decision. An agent must not run a restore.

## After any incident

1. `GOTCHAS.md` entry: date, severity, symptom → cause → fix
2. If it changed how the system works, a `DECISIONS/` entry too
3. If a test would have caught it, write that test in the same PR
