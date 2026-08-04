# AGENTS.md

Rules for AI agents working in this repo. Humans start at `README.md`.

Read this file completely before your first edit. Then load only the docs the
routing table below sends you to — not the whole `docs/` tree.

---

## The one thing people get wrong

**ONE deploy, ONE `wrangler.toml`. `frontend/` = ASSETS binding, `backend/` = Worker.
NO Pages project exists. If you think there is one, your context is stale.**

---

## Before you touch anything

1. Read this file
2. Read `docs/ENGINEERING/ARCHITECTURE.md`
3. Read the routing table below and load **only** what your task needs
4. Read `docs/ENGINEERING/GOTCHAS.md` if you are near anything fragile
5. Read the relevant `docs/DECISIONS/` entry before changing architecture

Do not start blind. Do not read all of `docs/` — it is routed on purpose.

## Routing table

| If you are… | Read |
|---|---|
| Building the frontend | `docs/FRONTEND_HANDOFF.md` → `docs/SPEC/API.md` → `docs/INTENT/NORTH.md` → `docs/SPEC/SURFACES.md` |
| Adding or changing a scan check | `docs/SPEC/FEATURES/scan-engine.md` → `docs/ENGINEERING/TESTING.md` → `backend/src/scanner/scoring.ts` |
| Touching anything in `scanner/target.ts` | `docs/SPEC/SECURITY.md` **first**, then `tests/unit/target.test.ts` |
| Changing an API endpoint | `docs/SPEC/API.md` (and update it — CI compares it to the router) |
| Touching auth or sessions | `docs/SPEC/AUTH.md` → `docs/DECISIONS/0006-clerk-owns-the-session.md` |
| Changing a plan limit | `backend/src/plans.ts` → `docs/SPEC/FEATURES/plan-gating.md` → `docs/INTENT/NORTH.md` |
| Writing user-facing copy | `docs/INTENT/COPY.md` → `docs/INTENT/banned-words.txt` |
| Changing bindings, vars or secrets | `docs/ENGINEERING/ENV.md` (update it in the same commit) |
| Deploying, or debugging a deploy | `docs/ENGINEERING/DEPLOYMENT.md` |
| Responding to something broken | `docs/ENGINEERING/INCIDENT_RESPONSE.md` → `docs/ENGINEERING/GOTCHAS.md` |
| Changing a database schema | `docs/DECISIONS/0005-migrations-outside-the-deploy.md` → `docs/SPEC/ENTITIES/` |

## Branch model

```
claude/<task>   feature work — yours
beta            staging
master          production. Push to master IS the production deploy.
```

```
claude/<task> → PR into beta → reviewer agent → merge to beta
              → human tests beta → human merges beta → master → production
```

**You may:** create `claude/*` branches, commit, push them, open PRs into `beta`,
respond to review.

**You may not:** push to `beta`, push to `master`, merge your own PR, merge
anything into `master`, change production secrets, or run `wrangler deploy`.

Only the human owner merges `beta` into `master`, because that merge is the
production release.

## Before every PR

```bash
npm run typecheck
npm test
npm run validate
```

`validate` is the deploy gate: typecheck, contract bindings, API surface drift,
banned words. If it fails, the deploy would have failed.

## PR description must include

```
what changed
why it changed
files touched
how it was tested
risk level
rollback notes
```

If you cannot explain the diff, do not open the PR.

## Commits

Conventional Commits plus a `Goal:` trailer. Enforced by
`scripts/commit-hook.sh`. There is no `CHANGELOG.md` — it is generated from git.

```
fix: stop unreachable sites collecting cookie points

Goal: a domain that does not resolve should not grade above F
```

## Hard rules

1. **Never weaken `scanner/target.ts`.** It is the SSRF boundary on a public,
   unauthenticated endpoint that makes Radar fetch a URL a stranger chose. Read
   `docs/SPEC/SECURITY.md` before touching it. Never delete
   `tests/unit/target.test.ts`.
2. **Never break the point budget.** The base score is exactly 100 across 12
   checks. New points come from somewhere else. `assertScoringIntegrity` fails
   the suite if they do not add up.
3. **Never let a paywall change a fact.** Plans change how much detail a report
   shows. The score, the grade and the list of findings are identical on every
   plan.
4. **Never overclaim in copy.** Radar reports publicly visible configuration. It
   certifies nothing. `banned-words.txt` is enforced and fails the deploy.
5. **Never add a runtime dependency without a `DECISIONS/` entry.** There are
   currently zero, and that is a feature.
6. **Never make a check call `fetch`.** Checks are pure functions of
   `ScanContext`. See `docs/DECISIONS/0002-observation-and-checks-are-separate.md`.
7. **Never silence an error.** No bare `catch {}`. No stack traces, binding names
   or upstream bodies in a response.
8. **Never point beta at production resources.**
9. **Never commit `.dev.vars`, `.env`, or a secret.**
10. **Never claim something is tested when you only eyeballed it.**

## Adding a scan check

1. Write it in the right `backend/src/scanner/checks/` file, as a pure function of `ScanContext`
2. Register it in `runChecks` (`scanner/index.ts`)
3. Scored? Add id and points to `BASE_POINT_BUDGET` — the base must still total 100
4. Not scored? `points.max: 0`
5. Add cases to `tests/unit/checks.test.ts`, including the boring absent-header one
6. If it could read "absence of evidence" as a pass, guard it on `context.https.reachable`

## Adding an API endpoint

1. Handler in `backend/src/routes/`
2. Register it in the router in `backend/src/index.ts`
3. Document it in `docs/SPEC/API.md` with a `### METHOD /path` heading — CI compares the two and fails on drift
4. Validate every input at the boundary via `lib/validate.ts`
5. Throw `ApiError` with a user-safe message; put the cause in `internal`

## Doc rules

- Every file in `docs/` carries `updated: YYYY-MM-DD` front-matter, refreshed when you change it
- `docs/SPEC/FEATURES/` and `docs/SPEC/ENTITIES/` files must list real `tests:` paths — CI checks they exist and are non-empty
- `docs/DECISIONS/` is **immutable and append-only**. Never edit an accepted decision; write a new one that supersedes it.
- `docs/ENGINEERING/GOTCHAS.md` is append-only, newest first. Add an entry whenever you lose an hour to something.
- Keep files under ~250 lines. Past that, split by concern rather than letting a doc become a place nobody reads.

## Repo map

```
backend/src/     the Worker — see docs/ENGINEERING/ARCHITECTURE.md for the full map
backend/migrations/  D1 migrations, applied separately from deploys
frontend/        static assets served via the ASSETS binding
docs/INTENT/     why — business truth
docs/SPEC/       what must be true — behaviour contracts
docs/ENGINEERING/  how it is implemented
docs/DECISIONS/  numbered, immutable
tests/unit/      pure-function tests
scripts/         the enforcement teeth
```

## Current state

The backend is complete: scan engine, storage, quota, Clerk auth, saved sites,
Plus reservations, plan gating. 134 unit tests pass.

The frontend does not exist. `frontend/index.html` is a placeholder — delete it.

Not built on purpose: billing, crawling, TLS details, secret scanning, scheduled
scans, alerts, exports. Those are Plus features gated behind demand. Do not build
them without a decision saying to.
