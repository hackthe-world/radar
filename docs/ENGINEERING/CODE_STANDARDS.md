---
updated: 2026-07-31
owner: backend
---

# Code standards

Boring, explicit, hard to misuse. If an agent can misread it, rewrite it until
the system is obvious.

## Naming

| Thing | Convention |
|---|---|
| variables, functions | `camelCase` |
| types, interfaces, classes | `PascalCase` |
| non-component files | `kebab-case.ts` |
| folders | `kebab-case` |
| constants | `UPPER_SNAKE_CASE` |
| env vars, Cloudflare bindings | `UPPER_SNAKE_CASE` |

No `data`, `thing`, `temp`, `result2`, `handleStuff`. A name should say what it
owns and why it exists.

## No magic values

Numbers and strings that carry product meaning live in one named place:

- Plan limits → `backend/src/plans.ts`
- Point budget and grade bands → `backend/src/scanner/scoring.ts`
- Timeouts and body caps → `backend/src/scanner/fetcher.ts`
- Early-access seats → `backend/src/routes/reservations.ts`

`GET /api/catalogue` serves the scoring model and plan table from those same
constants, so the frontend never keeps a second copy of a number that can drift.

## Layering

```
routes/   → HTTP shape only: parse, validate, delegate, respond
data/     → all SQL. Routes never write a query.
scanner/  → all scan logic. Pure functions of ScanContext below collect.ts.
lib/      → cross-cutting: errors, http, validate, crypto, cookies, log
```

A route that reaches past `data/` into SQL, or a check that calls `fetch`, is a
layering break — fix it rather than following it.

## Errors

Every failure path is explicit.

- Throw `ApiError(code, message)`. `message` is written for the user; `internal` carries the cause and is logged, never serialised.
- No bare `catch {}`. If a catch is genuinely empty, a comment says why — see the two in `fetcher.ts`, where a socket is already gone.
- No stack traces, binding names, upstream bodies or secrets in a response.
- Client errors (4xx) are not logged. Server errors (5xx) always are.

```ts
throw new ApiError('invalid_target', 'Radar cannot scan private IP addresses.');

throw new ApiError('scan_failed', 'The scan could not be completed. Please try again.', {
  internal: cause,   // logged, never sent
});
```

## Validation

Validate at the boundary, before anything is written or fetched. Frontend
validation is a convenience for the user; `lib/validate.ts` is the one that
counts.

Concretely: a scan target is validated *before* quota is spent, so a typo never
costs a user a scan.

## Comments

Comment the **why**, never the what. `// increment the counter` above
`used += 1` is noise. These are load-bearing:

```ts
// Increments first and rejects if the result exceeds the plan limit — the
// reverse order would leave a race open between the read and the write.

// The signature is deliberately not verified: this token arrived in the body of
// a TLS request Radar made directly to api.workos.com using its own API key.
```

If a decision took thought, the next reader deserves the reasoning. If it was
obvious, say nothing.

## Runtime

Workers, not Node. Before using an API, confirm it exists here.

- `crypto.subtle`, `crypto.randomUUID`, `AbortSignal.timeout` — available
- `Headers.getSetCookie()` — available, and **required** for cookies (see `GOTCHAS.md`)
- `Buffer`, `fs`, `path`, most of `node:` — not available without `nodejs_compat`, and not worth pulling in

## Dependencies

Runtime dependencies: **zero**. The router is 90 lines because a routing library
would be more code than the 13-entry table it manages. WorkOS is three HTTP
calls, not an SDK that expects Node built-ins.

Adding a runtime dependency needs a `DECISIONS/` entry. Adding a dev dependency
that is not actually used is worse than not adding it — that is why
`@cloudflare/vitest-pool-workers` was removed rather than left in "for later".

## Commits

Conventional Commits, plus a `Goal:` trailer. Enforced by
`scripts/commit-hook.sh`.

```
feat: score CSP strength by subtraction

Goal: users can tell a weak policy from a missing one

fix: stop unreachable sites collecting cookie points

Goal: a domain that does not resolve should not grade above F
```

Small logical units. Do not mix unrelated changes. Never commit `.env`,
`.dev.vars`, or generated output.
