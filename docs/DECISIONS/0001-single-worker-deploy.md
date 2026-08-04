# 0001 — One Worker, one deploy

**Date:** 2026-07-31
**Status:** accepted

## Context

The Engineering OS default architecture is `frontend Worker → service binding →
internal backend Worker`, so the backend has no public routes and the public
surface stays minimal.

Radar does not fit that shape. The scan API *is* the public product: guests use
it with no account, and the whole funnel depends on a stranger being able to
scan without friction. There is nothing to hide behind a proxy.

The Documentation Standards v3 repo tree also specifies the opposite of the
older Repo Standards page — `frontend/` as an ASSETS binding and `backend/` as
the Worker, one `wrangler.toml`, explicitly stating that "frontend/backend split
as separate deploys" is dead. v3 is the newer standard.

The Worker `hacktheworld-radar` was already created with root directory `/` and
deploy command `npx wrangler deploy`, which requires `wrangler.toml` at the repo
root.

## Decision

One Worker, one `wrangler.toml` at the repo root. `backend/src` is the Worker,
`frontend/` is served through the `ASSETS` binding, `run_worker_first =
["/api/*"]` routes API paths to code and everything else to static files.

No Pages project. No second Worker. No service binding.

`wrangler.toml` sits at the repo root rather than `backend/` as the v3 tree
draws it, because the deploy command runs from `/`. The rule that matters —
exactly one of them — is preserved.

## Business reason

Two deploys for a product with one public surface is cost with no benefit: an
extra hop on every scan request, two sets of bindings to keep in sync, and a
second thing to roll back during an incident. The security argument for hiding a
backend does not apply to an API that is deliberately public.

Minimal public surface is still achieved, just differently: 13 routes, all under
`/api/`, all listed in `docs/SPEC/API.md`, all drift-checked against the router,
all validated at the boundary.

## Impact

**Easier:** one deploy, one rollback, one log stream. The frontend and API share
an origin, so the session cookie is same-origin and no CORS policy exists to get
wrong.

**Harder:** the frontend and backend release together — a frontend fix cannot
ship without redeploying the Worker. Acceptable at this size, and the deploy
takes under a minute.

**To undo:** split `backend/` into its own Worker, add a service binding, move
routes. The layering already supports it: `routes/` is the only HTTP-aware layer.
