# Radar

Website security scanner. Enter a domain, get a score, a grade and findings you
can act on. Free scan, no account needed.

Live at [radar.hackthe.world](https://radar.hackthe.world).

**AI agents: read [`AGENTS.md`](AGENTS.md) first, not this file.**

## What it does

18 checks across transport security, HTTP headers, Content Security Policy,
cookies, CORS, page content and information disclosure. 12 of them are scored,
totalling 100 points, plus a 5-point bonus for a valid `Permissions-Policy` —
so 105 is the maximum and only a site that clears everything reaches S+.

| Grade | Score |
|---|---|
| S+ | 101–105 |
| S | 93–100 |
| A | 85–92 |
| B | 75–84 |
| C | 65–74 |
| D | 50–64 |
| F | 0–49 |

Radar reads publicly visible configuration. It sends only GET and HEAD requests,
never attacks a target, and certifies nothing.

## Status

**Backend: done.** Scan engine, report storage, shareable links, per-plan quota,
WorkOS sign-in, saved sites, Plus early-access reservations, plan-based
redaction. 134 unit tests.

**Frontend: not built.** `frontend/index.html` is a placeholder. Start at
[`docs/FRONTEND_HANDOFF.md`](docs/FRONTEND_HANDOFF.md).

## Run it locally

```bash
npm install
cp .dev.vars.example .dev.vars          # then fill it in
npx wrangler d1 migrations apply radar-db --local
npm run dev
```

Then:

```bash
curl localhost:8787/api/health
curl -X POST localhost:8787/api/scan \
  -H 'content-type: application/json' -d '{"url":"example.com"}'
```

Scanning, reports, quota and the catalogue all work offline against local D1.
Sign-in needs a WorkOS redirect URI registered for
`http://localhost:8787/api/auth/callback` — see
[`docs/ENGINEERING/ENV.md`](docs/ENGINEERING/ENV.md).

## Commands

```bash
npm run dev          # wrangler dev — frontend and API on one origin
npm test             # unit tests
npm run typecheck
npm run validate     # the deploy gate: typecheck + contracts + API drift + banned words
npm run db:migrate   # apply migrations to production D1
```

## How it is built

One Cloudflare Worker serves both the API (`/api/*`) and the static frontend
(everything else) in a single deploy. No Pages project, no second Worker.

```
backend/src/     Worker: routes, scanner, data access
frontend/        static assets, served via the ASSETS binding
docs/            intent, specs, engineering, decisions
tests/unit/      pure-function tests
scripts/         validation that gates the deploy
```

Zero runtime dependencies.

## Deploying

**Push to `master` deploys production.** Cloudflare Workers Builds watches the
repo and runs `npx wrangler deploy`. Nobody deploys by hand.

Work happens on `claude/*` branches → PR into `beta` → the human owner merges
`beta` into `master`. See
[`docs/ENGINEERING/DEPLOYMENT.md`](docs/ENGINEERING/DEPLOYMENT.md).

## Docs

| | |
|---|---|
| [`AGENTS.md`](AGENTS.md) | Rules and routing for AI agents |
| [`docs/FRONTEND_HANDOFF.md`](docs/FRONTEND_HANDOFF.md) | Everything needed to build the frontend |
| [`docs/SPEC/API.md`](docs/SPEC/API.md) | Every endpoint, drift-checked against the router |
| [`docs/INTENT/NORTH.md`](docs/INTENT/NORTH.md) | What Radar is, who it is for, what it must never do |
| [`docs/ENGINEERING/ARCHITECTURE.md`](docs/ENGINEERING/ARCHITECTURE.md) | How it fits together |
| [`docs/ENGINEERING/ENV.md`](docs/ENGINEERING/ENV.md) | Bindings, vars, secrets |
| [`docs/ENGINEERING/GOTCHAS.md`](docs/ENGINEERING/GOTCHAS.md) | The landmines, dated |
| [`docs/DECISIONS/`](docs/DECISIONS/) | Why things are the way they are |
