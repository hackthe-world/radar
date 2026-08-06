---
updated: 2026-07-31
owner: backend
---

# Testing

```bash
npm test          # unit suite
npm run validate  # typecheck + contracts + surfaces + banned words
```

## Strategy

The scan engine is built so that the risky logic is testable without a network.
Observation (`collect.ts`) and judgement (`checks/`) are separate: every check is
a pure function of a `ScanContext`. A test describes a website by writing down
its headers, not by standing up a fixture server.

That is why `tests/unit/checks.test.ts` covers nonce-protected CSP,
`SameSite=None` without `Secure`, and reflected CORS origins in milliseconds. If
a change makes a check reach for the network, that change is wrong.

## What is covered

| File | Covers |
|---|---|
| `tests/unit/scoring.test.ts` | The point budget sums to 100; every grade band; a perfect site scores 105/100 and S+; an unreachable site earns nothing it did not prove |
| `tests/unit/target.test.ts` | The SSRF boundary — loopback, private ranges, cloud metadata, IPv6, internal TLDs, protocol abuse |
| `tests/unit/checks.test.ts` | Per-check behaviour, concentrating on cases a naive scanner gets wrong |
| `tests/unit/plans.test.ts` | Plan limits match the published table; redaction never changes a score |
| `tests/unit/router.test.ts` | Route matching, method vs path errors, the open-redirect guard on `returnTo` |

## The contract ↔ test binding

Every file in `docs/SPEC/FEATURES/` and `docs/SPEC/ENTITIES/` declares which
tests prove it:

```yaml
---
updated: 2026-07-31
tests:
  - tests/unit/scoring.test.ts
  - tests/unit/checks.test.ts
---
```

`scripts/check-contracts.mjs` fails the build if any listed path is missing or
empty. A spec that claims to be tested by a file nobody wrote is worse than no
spec — it is a spec that lies.

## Three tests that must never be deleted

1. **`target.test.ts`** — Radar fetches user-supplied URLs from Cloudflare's
   network. A hole here turns the product into a request-forgery proxy with a
   public form on the homepage. This is the highest-stakes file in the repo.
2. **"the point budget sums to exactly 100"** — the score is a published product
   promise, repeated on the pricing page and in every report.
3. **"redaction never changes the score or the findings list"** — if it did, a
   user would see a different grade before and after upgrading, and the report
   would stop being honest.

## What is not covered yet

**`collect.ts`** — the observation phase is the one part of the scanner that
touches the network, so none of it is unit-tested. That includes the
`meta.notes` entries: the 5xx "these findings describe an error page" warning,
the non-HTML content-type note, and the CORS-probe-failed note. All three were
verified by hand against a running Worker; none of them have a regression test.

**D1 behaviour** — quota races, session lifecycle, scan storage and expiry.
These need `@cloudflare/vitest-pool-workers` and a `tests/integration/`
directory; the dependency was deliberately left out rather than added unused.

Write them when you touch quota or sessions. The highest-value one is
**concurrent scan requests must not exceed the daily limit** — the UPSERT is
written to make that safe, and nothing currently proves it. Second is the
5xx note, because a scanner that silently grades an error page is a scanner
that publishes a wrong grade.

End-to-end tests belong with the frontend, driven from `docs/SPEC/SURFACES.md`.

## Adding a check

1. Write it in the right `scanner/checks/` file as a pure function of `ScanContext`
2. Register it in `runChecks` in `scanner/index.ts`
3. If it scores, add its id and points to `BASE_POINT_BUDGET` — the base must
   still total 100, so points have to come from somewhere else
4. If it does not score, `points.max` is `0`
5. Add cases to `checks.test.ts`, including the boring absent-header one

`assertScoringIntegrity` fails the suite if the checks and the budget disagree,
if an id is duplicated, or if a scored check is missing entirely. You cannot
quietly break the score.
