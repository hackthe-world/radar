---
updated: 2026-08-01
owner: backend
tests:
  - tests/unit/router.test.ts
  - tests/unit/plans.test.ts
---

# Accounts

## Business purpose

An account is what turns a one-off scan into a habit: it raises the daily limit,
keeps history, saves websites, and extends report links from 24 to 48 hours.
Sign-in must be so cheap that it never competes with running a scan.

## Requirements

1. Sign-in is Clerk. Radar renders no auth form and never handles a password.
2. Clerk owns the session too: Radar stores none, signs none, and exposes no auth endpoint.
3. An account row is created on the first request carrying a valid token for an unknown user — no separate registration step.
4. Identity is `clerk_user_id`. Email is a cached display value and never decides who someone is.
5. Every request verifies the token's signature, `exp`, `nbf`, `sub` and `azp`.
6. Verification is networkless when `CLERK_JWT_KEY` is set; otherwise JWKS is fetched once per isolate.
7. An expired, malformed or foreign token is treated as **no token** — the request continues as a guest.
8. A Clerk outage during a JWKS fetch throws rather than silently downgrading a paying user to guest limits.
9. Email and name refresh from Clerk at most once a day; a failed lookup keeps the cached value.
10. `GET /api/me` returns plan, capabilities, quota, recent scans and saved sites in **one** request.
11. `POST /api/scans/claim` attaches guest scans to an account, but only rows with no owner.

## Non-goals

- **No roles or permissions.** Every account is one user with a plan. Teams-tier roles are a future feature and nothing anticipates them.
- **No analytics dashboard.** The account area shows plan, scans remaining, recent scans, saved sites, upgrade and sign out. Per the launch plan: do not build a dashboard before usage is proven.
- **No account deletion endpoint.** The cascade exists in the schema; the action is manual support until someone asks.
- **No "remember me", API keys, or organizations.**

## Acceptance

- [x] `safeReturnPath` rejects absolute and protocol-relative URLs — `router.test.ts`
- [x] `capabilities` drives limits rather than the plan name — `plans.test.ts`
- [ ] A tampered or expired token resolves to a guest, not a 401 — **needs an integration test**
- [ ] A token with a foreign `azp` is rejected — **needs an integration test**
- [ ] Two concurrent first requests for the same Clerk id produce one `users` row — **needs an integration test against D1**
- [ ] Claiming cannot steal a scan that already has an owner — **needs an integration test against D1**

## Notes

Requirement 7 is deliberate: a stale tab should still be able to run a public
scan rather than hitting a 401 on something that never needed auth.

`GET /api/me` is one endpoint rather than four because the launch dashboard shows
all of it on one screen, and four round trips to render one screen is how a fast
product stops being one.

The open acceptance items are the strongest argument for adding
`tests/integration/`. They are all D1 behaviour, and none of them are provable
from a pure function.
