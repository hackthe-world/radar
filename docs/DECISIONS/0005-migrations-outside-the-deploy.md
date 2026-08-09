# 0005 — Migrations are not part of the deploy

**Date:** 2026-07-31
**Status:** accepted

## Context

Push to `master` deploys production via Cloudflare Workers Builds, running
`npx wrangler deploy`. The obvious convenience is to change that to
`npx wrangler d1 migrations apply radar-db --remote && npx wrangler deploy`, so
schema and code always ship together.

Tempting, and wrong in a specific way: it makes every production deploy capable
of mutating the database, triggered by a merge. A revert would redeploy old code
against a migrated schema, and a bad migration would apply itself before anyone
saw the build succeed.

## Decision

`wrangler deploy` does not touch D1. Migrations are a separate, deliberate
command:

```bash
npm run db:migrate          # production
npm run db:migrate:staging  # staging (the `beta` branch deploys here)
npm run db:migrate:local    # local
```

Schema changes follow expand-and-contract, in this order:

1. Ship code that works with **both** the old and new schema
2. Apply the migration
3. Ship code that requires the new schema

The dashboard deploy command stays `npx wrangler deploy` and is not changed.

## Business reason

The database holds every scan, account and reservation Radar has. A deploy is a
routine, frequent, agent-generated event; a schema change is rare and
consequential. Coupling them gives the frequent event the blast radius of the
rare one.

Rollback is the concrete case. Reverting a commit must restore working
production. If deploys applied migrations, a revert would put old code in front
of a new schema — and D1 has no automatic down-migration, so recovery would mean
writing a forward migration under incident pressure.

## Impact

**Easier:** reverts are always safe. A bad deploy cannot corrupt the schema.
Migrations get run by a human who is watching.

**Harder:** two steps instead of one, and a real chance someone forgets step 2.
The symptom is clear — `/api/health` reports `database: unreachable`, or queries
fail on a missing column — and both `DEPLOYMENT.md` and `INCIDENT_RESPONSE.md`
name that as the first thing to check.

**Consequence:** the initial migration has **not** been applied to production.
`npm run db:migrate` is item one on the first-deploy checklist in
`DEPLOYMENT.md`. Until it runs, scanning works and anything touching D1 fails.

**To undo:** change the deploy command in the Workers Builds settings. Write a
new decision superseding this one first, and say what changed about the risk.
