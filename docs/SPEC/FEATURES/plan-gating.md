---
updated: 2026-07-31
owner: backend
tests:
  - tests/unit/plans.test.ts
---

# Plan gating

## Business purpose

The free scan is the marketing; paid plans are the business. This feature decides
what each plan gets — and, just as importantly, what it does not lose. A user who
cannot trust a free score will never pay for a detailed one.

## Requirements

1. Four plans: `guest` (no session), `free`, `plus`, `team`.
2. Daily scan limits: 5 / 10 / 25 / 100. Enforced atomically — parallel requests must not exceed the limit.
3. Report links are permanent on every plan. `plus` and `team` may additionally *set* an expiry on a report they own, and clear it again; `guest` and `free` may not set one, and never need to clear one.
4. Saved-site caps: 0 / 3 / 25 / 250.
5. Scan history: none / last 10 / unlimited / unlimited.
6. Detailed evidence and remediation guidance are Plus and above.
7. **The score, the grade and the list of findings are identical on every plan.** Only depth varies.
8. Redaction happens on read, never on write — the stored report is always complete.
9. Upgrading retroactively reveals detail on scans already run.
10. Every limit is decided in `plans.ts` and nowhere else.
11. `GET /api/catalogue` serves the plan table from those same constants.

## Non-goals

- **No billing.** Plus is a reservation list. See `0004-plus-launches-as-early-access.md`.
- **No plan self-service.** A plan changes by updating the `users` row directly. There is no upgrade endpoint because there is nothing to charge.
- **No per-feature entitlement system.** `PlanCapabilities` is a flat object. A general entitlement engine for four plans would be more machinery than product.
- **No trials, coupons or grandfathering.**

## Acceptance

- [x] Scan limits, `temporaryLinks` and saved-site caps match the published table — `plans.test.ts`
- [x] `expiresInHours` accepts 1–8760 or `null`, and rejects an absent field — `plans.test.ts`
- [x] `remediationGuidance` and `detailedEvidence` are false for guest and free, true for plus and team — `plans.test.ts`
- [x] Redaction never changes `score`, `summary`, or the findings list — `plans.test.ts`
- [x] Truncated evidence is marked `truncated: true` and counted in `limits.evidenceWithheld` — `plans.test.ts`
- [x] Every plan in `PLANS` has capabilities defined — `plans.test.ts`
- [ ] Concurrent scans cannot exceed the daily limit — **needs an integration test against D1**

## Notes

Requirement 7 is the one that matters most and is the easiest to erode. Every
future "what if free users only saw the top 3 findings" idea should be measured
against it: hiding *detail* is a paywall, hiding *findings* makes the free score
a lie, and the free score is what earns the sign-up.

`limits.evidenceWithheld` is the real count of withheld items, so upgrade prompts
can be specific and true rather than invented.
