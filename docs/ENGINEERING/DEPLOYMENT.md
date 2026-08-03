---
updated: 2026-08-03
owner: backend
---

# Deployment

## How Radar deploys

**Push to `master` deploys production. Nothing else does.**

Cloudflare Workers Builds is connected to `hackthe-world/radar`. It has two
triggers, and they do different things:

| Trigger | Branches | Result |
|---|---|---|
| Deploy default branch | `master` | **deploys** — production traffic moves |
| Deploy non-production branches | everything else | **uploads a preview version** — no traffic moves |

A branch push is safe. What is *not* safe is anything that promotes "the latest
uploaded version", because the latest upload is usually a preview from a branch.

> **Setting a secret or variable in the Cloudflare dashboard is exactly that.**
> It creates a new version to carry the binding, built from the most recent
> upload — and deploys it. On 2026-08-02 that shipped `claude/frontend-radar` to
> production and broke sign-in for a day. See `GOTCHAS.md`.

Use `npx wrangler secret put`, which attaches the secret to the current
deployment rather than promoting a preview. If you do use the dashboard, push
`master` immediately afterwards.

Nobody runs `wrangler deploy` by hand against production. If you find yourself
about to, stop — the deployed state must be explainable from git, and a manual
deploy makes that false.

`keep_vars = true` preserves dashboard-managed plain-text variables such as
`CLERK_PUBLISHABLE_KEY`; values explicitly declared in `wrangler.toml` still win.

| Setting | Value |
|---|---|
| Repository | `hackthe-world/radar` |
| Branch | `master` |
| Root directory | `/` |
| Build command | `npm run build` |
| Deploy command | `npx wrangler deploy` |
| Previews | disabled |

## The path a change takes

**While Radar is in prototyping: work lands directly on `master`.** The owner
decided this on 2026-08-01 — there is no production traffic to protect yet, and
a review gate between an agent and a site with no users costs more than it
saves. Agents commit to `master` and push.

The moment Radar has real users, restore the gate below.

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
npm run db:migrate:beta     # beta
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
- [x] Confirm Radar scores A or better on its own scan — 100/105, grade S, 2026-08-02
- [x] Set `TURNSTILE_SITE_KEY`, confirm the widget renders, then flip `REQUIRE_TURNSTILE` to `"true"` — done 2026-08-03
- [x] Clerk bot protection enabled 2026-08-03
- [x] `npm run db:migrate` for `0003_analytics.sql`, then confirm events are recording — 2026-08-03
- [ ] Set `ADMIN_CLERK_USER_IDS` in `wrangler.toml`. Blocked until one account exists: sign in at `/account`, open `/admin`, and the denial page prints the Clerk id to paste.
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
