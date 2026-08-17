---
updated: 2026-07-31
owner: backend
tests:
  - tests/unit/scoring.test.ts
  - tests/unit/checks.test.ts
  - tests/unit/target.test.ts
---

# Scan engine

## Business purpose

The scan is the product. Everything else — accounts, plans, reports — exists to
deliver it. A user enters a domain and gets back a score, a grade and a list of
findings they can act on, without an account and without waiting long.

## Requirements

1. Accept a domain or URL, normalise it to an https origin, and scan only that origin.
2. Reject any target that resolves to internal, private or reserved address space, on the initial URL **and every redirect hop**.
3. Run 12 scored checks totalling exactly 100 points, plus one bonus check worth 5.
4. Run 6 informational checks that carry no points.
5. Grade the total: S+ 101–105, S 93–100, A 85–92, B 75–84, C 65–74, D 50–64, F 0–49.
6. Never award points for a check it could not actually perform.
7. Complete within the Worker's request budget: ≤12 outbound requests, 10s timeout each, 2 MiB body cap.
8. Return a report for an unreachable target rather than an error — "does not answer over HTTPS" is a finding.
9. Never send a request that could change state on a target. GET and HEAD only.
10. Produce plain-language descriptions that state what was observed and why it matters.
11. Be deterministic: the same observations must always produce the same score.

## Non-goals

- **No authentication, injection or business-logic testing.** Radar reads publicly visible configuration. This is a product boundary, not a roadmap gap.
- **No path brute-forcing.** Directory probes are limited to paths the scanned page already references. A wordlist scan is an attack, not an audit.
- **No multi-page crawling.** Homepage only. Crawling is a Plus feature and is not built.
- **No TLS certificate inspection.** Workers' `fetch` does not expose the peer certificate. Needs an external service; deferred to Plus.
- **No JavaScript execution.** Radar reads served HTML, not a rendered DOM. A site that injects its CSP client-side will be scored on what it actually sent.
- **No scoring of informational findings.** A deprecated header should not lower a score, and publishing a free file should not raise one.

## Acceptance

- [x] The base point budget sums to exactly 100 — `scoring.test.ts`
- [x] Every published grade boundary maps correctly — `scoring.test.ts`
- [x] A fully hardened site scores 105/100 and grades S+ — `scoring.test.ts`
- [x] An unreachable site grades F and earns nothing for checks it did not pass — `scoring.test.ts`
- [x] Loopback, private ranges, cloud metadata, IPv6 and internal TLDs are all rejected — `target.test.ts`
- [x] Non-standard ports, credentials in the URL and non-http schemes are rejected — `target.test.ts`
- [x] `'unsafe-inline'` alongside a nonce is **not** penalised — `checks.test.ts`
- [x] A site setting no cookies scores full cookie marks; an unreachable one scores zero — `checks.test.ts`
- [x] Reflected CORS origin plus credentials is critical — `checks.test.ts`
- [x] Active mixed content fails; passive warns — `checks.test.ts`
- [x] `assertScoringIntegrity` fails CI if checks and budget disagree — `scoring.test.ts`

## Notes

Observation (`collect.ts`) and judgement (`checks/`) are separate on purpose:
every check is a pure function of a `ScanContext`, so tests describe a website by
writing down its headers instead of standing up a fixture server. A change that
makes a check reach for the network is a change that breaks this property.

The bonus check exists so S+ means something. A site can be perfect on every base
check and still only reach S — S+ requires the `Permissions-Policy` header too.
