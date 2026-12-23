# Radar

Website security scanner. Enter a domain, get a score, a grade, and findings you
can act on. Free scan, no account needed.

Live at [radar.hackthe.world](https://radar.hackthe.world).

**AI agents: read [`AGENTS.md`](AGENTS.md) first, not this file.**

## What it does

18 checks across transport security, HTTP headers, Content Security Policy,
cookies, CORS, page content, and information disclosure. 12 of them are scored,
totalling 100 points, plus a 5-point bonus for a valid `Permissions-Policy`.
Radar always scores **out of 100**: the bonus sits above the denominator, so a
fully hardened site scores 105/100 and only a site that breaks 100 reaches S+.

| Grade | Score |
|---|---|
| S+ | 101-105 |
| S | 93-100 |
| A | 85-92 |
| B | 75-84 |
| C | 65-74 |
| D | 50-64 |
| F | 0-49 |

Radar reads publicly visible configuration. It sends only GET and HEAD requests,
never attacks a target, and certifies nothing.

## Status

**Live in production.** Single Cloudflare Worker serving the scan API, permanent
report links, embeddable SVG score badges, Wall of Fame, D1-backed analytics,
per-plan quotas, Turnstile verification, Clerk sign-in, and the built Astro
frontend from one origin.

## Run it locally

```bash
npm install
cp .dev.vars.example .dev.vars          # then fill it in
npx wrangler d1 migrations apply radar-db --local
npm run build
npm run dev
```

Then:

```bash
curl localhost:8787/api/health
curl -X POST localhost:8787/api/scan \
  -H 'content-type: application/json' -d '{"url":"example.com"}'
```

Scanning, reports, quota, and the catalogue all work offline against local D1.
Sign-in needs a Clerk development instance; see
[`docs/ENGINEERING/ENV.md`](docs/ENGINEERING/ENV.md).

## Commands

```bash
npm run dev           # wrangler dev: frontend and API on one origin
npm run dev:frontend  # astro dev for frontend work
npm run build         # build web/ into frontend/
npm test              # unit tests
npm run test:frontend # frontend checks
npm run typecheck
npm run validate      # deploy gate: typecheck + contracts + API drift + banned words
npm run db:migrate    # apply migrations to production D1
```

## How it is built

One Cloudflare Worker serves both the API (`/api/*`) and the static Astro
frontend (everything else) in a single deploy. No Pages project, no second
Worker.

```
backend/src/     Worker: routes, scanner, data access
web/             Astro frontend source
frontend/        built static assets, served via the ASSETS binding
content/         page copy and comparison entries
docs/            intent, specs, engineering, decisions
tests/unit/      pure-function unit tests
scripts/         validation and branch-aware deploy scripts
```

Zero runtime dependencies.

## Deploying

**Push to `master` deploys production.** Cloudflare Workers Builds runs
`npm run build` followed by `npm run ci:deploy`, which routes `master` to
production, `beta` to staging, and other branches to preview version uploads.
See [`docs/ENGINEERING/DEPLOYMENT.md`](docs/ENGINEERING/DEPLOYMENT.md).

## Docs

| | |
|---|---|
| [`AGENTS.md`](AGENTS.md) | Rules and routing for AI agents |
| [`docs/SPEC/API.md`](docs/SPEC/API.md) | Every endpoint, drift-checked against the router |
| [`docs/INTENT/NORTH.md`](docs/INTENT/NORTH.md) | What Radar is, who it is for, what it must never do |
| [`docs/ENGINEERING/ARCHITECTURE.md`](docs/ENGINEERING/ARCHITECTURE.md) | How it fits together |
| [`docs/ENGINEERING/ENV.md`](docs/ENGINEERING/ENV.md) | Bindings, vars, secrets |
| [`docs/ENGINEERING/GOTCHAS.md`](docs/ENGINEERING/GOTCHAS.md) | The landmines, dated |
| [`docs/DECISIONS/`](docs/DECISIONS/) | Why things are the way they are |

## License

[MIT](LICENSE)
