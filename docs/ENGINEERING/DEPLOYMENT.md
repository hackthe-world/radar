---
updated: 2026-08-09
owner: backend
---

# Deployment

## What this branch deploys

**This document describes the `beta` branch only.** Each branch carries its own
`wrangler.toml` naming exactly one Worker, and that file is the boundary. What
another branch ships is documented on that branch.

| | |
|---|---|
| Worker | `hacktheworld-radar-staging` |
| Hostname | `staging.radar.hackthe.world`, behind Cloudflare Access |
| Database | `radar-db-staging` |
| Ships from | `beta` |

`wrangler.toml` here defines **no wrangler environments**. There is one `name`
and no `[env.*]` blocks, so `wrangler deploy` has a single possible target and
no flag can redirect it. `--env` anything is an error, not a redirection.

That is deliberate, and it replaced a config that described several Workers at
once. The old shape leaned on a branch → `--env` table in `ci-deploy.mjs` to
pick between them, which meant the correct target depended on somebody getting a
string right — and a build step running `wrangler versions upload` with no
`--env` silently used the *top-level* name, which belonged to a different
Worker. Pushes to this branch stacked versions on it for days. Splitting the
config per branch did not fix that bug so much as delete the category.

**Deploy by hand:**

```
npm run deploy
```

It warns if you are not on `beta` or the tree is dirty, then runs
`wrangler deploy`. The warning is a courtesy; the config file is the boundary.

Workers Builds is connected to `hackthe-world/radar` with deploy command
`npm run ci:deploy`, which deploys when the built branch is `beta` and uploads
an inert version otherwise.

**Why the rule lives in git rather than a dashboard field:**

- **2026-08-04 — deployed too much.** The command was a bare `npx wrangler
  deploy`, which targets production regardless of branch. Five pushes shipped
  unreviewed code to real users in forty minutes. Two manual rollbacks.
- **2026-08-06 — deployed nothing.** The fix for that was to build `master`
  only, which made branch pushes silent. Three pushes to `beta` produced no
  staging version at all, and `staging.radar.hackthe.world` served two-day-old
  code while a green push read as "it is on staging now". A branch that deploys
  nowhere is not safe, it is just quiet.

`ci-deploy` fails closed: an unknown or missing branch uploads a version instead
of deploying one, and it refuses to run outside Workers Builds entirely.

A branch push is safe. What is *not* safe is anything that promotes "the latest
uploaded version", because the latest upload is usually a preview from a branch.

> **Setting a secret or variable in the Cloudflare dashboard is exactly that.**
> It creates a new version to carry the binding, built from the most recent
> upload — and deploys it. On 2026-08-02 that shipped `claude/frontend-radar` to
> production and broke sign-in for a day. See `GOTCHAS.md`.

Use `npx wrangler secret put`, which attaches the secret to the current
deployment rather than promoting a preview. If you do use the dashboard, push
`master` immediately afterwards.

`keep_vars = true` preserves dashboard-managed plain-text variables such as
`CLERK_PUBLISHABLE_KEY`; values explicitly declared in `wrangler.toml` still win.

| Setting | Value |
|---|---|
| Repository | `hackthe-world/radar` |
| Root directory | `/` |
| Build command | `npm run build` |
| Deploy command | `npm run ci:deploy` |
| Build for the default branch | enabled (`master`) |
| Build for non-production branches | **enabled** — otherwise `beta` never reaches staging |

Non-production branch builds must stay **on**. Turning them off is what silenced
`beta` on 2026-08-06. `ci-deploy` — not the dashboard — is what keeps those
builds off production traffic.

## The path a change takes

**The gate is on.** It was off during prototyping — the owner decided on
2026-08-01 that a review gate between an agent and a site with no users cost
more than it saved, and agents committed straight to `master`.

That ended on **2026-08-04**: Radar is live, serving real scans for real people,
and the prototyping exception expired with the condition that created it. Agents
now work on `claude/<task>`, open PRs into `beta` or `staging`, and **never push
to `master`**. Only the owner merges to `master`, because that merge is the
production release.

```
claude/<task>  →  PR into beta  →  reviewer agent  →  merge to beta
                                                          │
                                          beta deploys to staging
                                                          │
                                    human owner tests beta
                                                          │
                             human owner merges beta → master
                                                          │
                                          master deploys production
```

## Staging — `staging.radar.hackthe.world`

A production rehearsal on a real hostname, behind Cloudflare Access. Beta is a
`workers.dev` scratch deploy; staging is different on purpose, because the
things that only break on a real custom domain break here first:

- Clerk's `azp` check, which compares the token's origin to `PUBLIC_BASE_URL`
- Turnstile's hostname allowlist, which is bound to the widget's site key
- The self-scan through the `SELF` binding, which only makes sense on a hostname the zone serves
- Cookie scope and `Cross-Origin-Opener-Policy` behaviour during Clerk's OAuth popup

Config lives in `[env.staging]` in `wrangler.toml`. **Access does not** — it is
an account-level Cloudflare policy and wrangler has no say in it. Until that
policy exists the hostname is public, so create it *before* the first deploy.

### Set it up, in this order

```bash
# 1. Its own database. Never point staging at production data.
npx wrangler d1 create radar-db-staging
#    → paste the id into [[env.staging.d1_databases]] database_id

# 2. Schema. Migrations are not part of a deploy — see below.
npm run db:migrate

# 3. Secrets. Staging gets its own, not production's.
npx wrangler secret put CLERK_SECRET_KEY
npx wrangler secret put CLERK_JWT_KEY
npx wrangler secret put QUOTA_BYPASS_TOKEN
#    TURNSTILE_SECRET_KEY only once a staging widget exists — REQUIRE_TURNSTILE
#    is "false" until then, deliberately. See docs/DECISIONS/0008.

# 4. Access policy, BEFORE the first deploy. Zero Trust → Access → Applications
#    → Add a self-hosted application:
#      Domain      staging.radar.hackthe.world
#      Policy      Allow · Emails · <the operator addresses>
#      Session     24h
#    Then confirm an unauthenticated request is intercepted:
#      curl -sI https://staging.radar.hackthe.world/ | head -1   # expect a redirect to the Access login

# 5. Deploy.
npm run deploy
```

On this branch a bare `npx wrangler deploy` is the same thing as
`npm run deploy`: the config names one Worker and there is nothing else for it
to reach. That is the point of splitting the config per branch — the safe
command and the lazy command became the same command, so there is no longer a
version of this sentence that has to be remembered under pressure.

### Two things Access changes

**Access sets its own CSP on its login page.** A header probe from outside a
signed-in session reports a `Content-Security-Policy` that is Access's, not
Radar's, and it looks like a pass. Verify headers from a session that actually
reaches the app, and assert on a value only Radar sends —
`upgrade-insecure-requests`, or the Clerk origin in `script-src`. See
`GOTCHAS.md`.

**Radar cannot scan staging from the outside.** An external scan of
`staging.radar.hackthe.world` grades Access's login page, not Radar. The
`SELF` binding bypasses Access because it never leaves the Worker runtime, so a
self-scan run *from* staging is the one that reports the truth.

## The deploy gate

```json
"validate": "npm run typecheck && node scripts/check-contracts.mjs && node scripts/check-surfaces.mjs && node scripts/check-banned-words.mjs"
```

Chained by exit code — that chaining *is* the orchestration. There is no
`validate.ts` orchestrator to fall out of date.

| Check | Fails when |
|---|---|
| `typecheck` | TypeScript errors anywhere in `backend/` or `tests/` |
| `check-contracts` | A `SPEC/FEATURES` or `SPEC/ENTITIES` file names a test file that does not exist or is empty |
| `check-surfaces` | The router and `docs/SPEC/API.md` disagree about which endpoints exist |
| `check-banned-words` | Shipped copy contains a term from `docs/INTENT/banned-words.txt` |

`docs-staleness.mjs` is **not** in the gate. Broken contracts block a deploy;
stale docs are a nag. Putting staleness in the gate would teach everyone to bump
a date to ship, which makes the dates meaningless.

Run it before opening a PR:

```bash
npm run typecheck && npm test && npm run validate
```

## Commit hook

```bash
git config core.hooksPath scripts/git-hooks
mkdir -p scripts/git-hooks
ln -s ../commit-hook.sh scripts/git-hooks/commit-msg   # or copy it on Windows
```

Rejects commits without a `Goal:` trailer or a Conventional Commit subject.
There is no `CHANGELOG.md` — the changelog is generated on demand and therefore
never drifts:

```bash
git log --format='%s%n  %(trailers:key=Goal,valueonly)'
```

## Migrations

Migrations are **not** part of the deploy. `npx wrangler deploy` does not touch
D1, so a schema change is a deliberate, separate step:

```bash
npm run db:migrate          # production
npm run db:migrate:local    # local
```

Order matters, and it is not the obvious one:

1. Ship code that works with **both** the old and new schema
2. Apply the migration
3. Ship code that requires the new schema

Deploying a required column before the migration lands means every request 500s
until you catch up. See `docs/DECISIONS/0005-migrations-outside-the-deploy.md`
for why this is manual rather than chained into the deploy command.

## Rollback

**Code.** Revert the commit on `master` and push. The build redeploys the
previous state — this is the normal path, and it is fast.

```bash
git revert <sha> && git push origin master
```

**Faster, if the build queue is slow.** Cloudflare dashboard → Workers →
`hacktheworld-radar` → Deployments → roll back to the previous version. Then
revert the commit anyway, or the next push re-deploys the broken code.

**Schema.** There is no automatic down-migration. Write a forward migration that
undoes the change. D1 supports time-travel restore for genuine data loss — see
`INCIDENT_RESPONSE.md`.

**Routing.** If `radar.hackthe.world` misbehaves after a deploy, delete the
`[[routes]]` block in `wrangler.toml` and push. The Worker stays reachable on its
`workers.dev` URL while you debug.

## First-deploy checklist

Once, before this is really live:

- [x] `npm run db:migrate` — schema applied 2026-08-01
- [x] `npx wrangler secret put CLERK_SECRET_KEY`
- [x] Intentionally omit `CLERK_JWT_KEY`; `CLERK_SECRET_KEY` provides the JWKS fallback
- [x] Set the `CLERK_PUBLISHABLE_KEY` variable in the Cloudflare dashboard
- [x] `npx wrangler secret put QUOTA_BYPASS_TOKEN` — temporary, see `DECISIONS/0007`
- [x] Confirm `GET /api/health` returns `{"status":"ok","database":"ok"}` — 2026-08-02
- [x] Create the Turnstile widget and set `TURNSTILE_SECRET_KEY`
- [x] Render Turnstile in the frontend and send its token — scan forms, Plus form, sign-in gate
- [x] Confirm Radar scores A or better on its own scan — 100/100, grade S, 2026-08-02
- [x] Set `TURNSTILE_SITE_KEY`, confirm the widget renders, then flip `REQUIRE_TURNSTILE` to `"true"` — done 2026-08-03
- [x] Clerk bot protection enabled 2026-08-03
- [x] `npm run db:migrate` for `0003_analytics.sql`, then confirm events are recording — 2026-08-03
- [x] Set `ADMIN_CLERK_USER_IDS` after native Clerk/Radar account E2E — 2026-08-03
- [ ] Decide what happens to the Cloudflare Access application in front of `radar.hackthe.world`. While it is there the site is private — deliberately, for now.

**Access and analytics are the same decision.** Nothing can be measured while
Access is in front of the site: every visitor is turned away before Radar sees
them, so the dashboard reads zero for a reason that has nothing to do with the
product. The instrumentation is ready; the first honest week of numbers starts
the day Access comes off.

Until the Clerk secrets are set, scanning works and any request carrying a
session token returns a clean 500. That is the intended failure mode, not a bug.

## Verifying a deploy

Run this from outside the browser you normally use. A browser that holds a
Cloudflare Access session sees a working site when nobody else can.

```bash
# 1. Is the code you are reading the code that is running?
git rev-parse HEAD origin/master

# 2. Is anything in front of the Worker? Any output here means the public
#    cannot reach the site — see GOTCHAS.md.
curl -sI https://radar.hackthe.world/api/health | grep -i cf-access-domain

# 3. Does it answer with JSON, not an HTML login page?
curl -s https://radar.hackthe.world/api/health
curl -s https://radar.hackthe.world/api/catalogue | head -c 400
curl -s -X POST https://radar.hackthe.world/api/scan \
  -H 'content-type: application/json' -d '{"url":"example.com"}'

# 4. Is analytics recording? 202 with a count means the events table is live.
curl -s -X POST https://radar.hackthe.world/api/events \
  -H 'content-type: application/json' \
  -d '{"events":[{"name":"page_view","surface":"home","props":{"surface":"home"}}]}'

# 5. Is the stats endpoint closed to strangers? Must be 404, not 200.
curl -s -o /dev/null -w '%{http_code}\n' https://radar.hackthe.world/api/stats
```

**Assert on the body, never on the status code alone.** Cloudflare Access
returns its sign-in page with HTTP 200, so a check that only looks for `200`
passes while the product is completely unreachable.

If `database` is `unreachable`, the migration or the binding is the problem, and
no amount of reading the scanner will tell you that.
