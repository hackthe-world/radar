---
updated: 2026-08-01
owner: backend
---

# Deployment

## How Radar deploys

**Push to `master` deploys production. Nothing else does.**

Cloudflare Workers Builds is connected to `hackthe-world/radar`, watching
`master`. On push it installs dependencies and runs `npx wrangler deploy` from
the repo root.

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

Agents never push to `beta` or `master`. Only the human owner merges into
`master`, because that merge *is* the production release.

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
- [ ] Confirm `GET /api/health` returns `{"status":"ok","database":"ok"}`
- [x] Create the Turnstile widget and set `TURNSTILE_SECRET_KEY`
- [ ] Render Turnstile in the frontend, send its token, then flip `REQUIRE_TURNSTILE`

Until the Clerk secrets are set, scanning works and any request carrying a
session token returns a clean 500. That is the intended failure mode, not a bug.

## Verifying a deploy

```bash
curl -s https://radar.hackthe.world/api/health
curl -s https://radar.hackthe.world/api/catalogue | head -c 400
curl -s -X POST https://radar.hackthe.world/api/scan \
  -H 'content-type: application/json' -d '{"url":"example.com"}'
```

Health first. If `database` is `unreachable`, the migration or the binding is the
problem, and no amount of reading the scanner will tell you that.
