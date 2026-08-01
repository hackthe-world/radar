---
updated: 2026-07-31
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

1. Sign-in is WorkOS AuthKit. Radar renders no auth form and never handles a password.
2. An account is created on first successful sign-in — no separate registration step.
3. Identity is `workos_user_id`. Email is a cached display value and never decides who someone is.
4. Email and name refresh from WorkOS on every sign-in.
5. Radar issues its own opaque session cookie; WorkOS tokens are never stored or sent to the browser.
6. Sessions last 30 days, absolute, and the row id is the HMAC of the cookie token.
7. An expired or unknown session is treated as no session — the request continues as a guest.
8. Sign-out ends both the Radar session and the WorkOS one.
9. `GET /api/me` returns plan, capabilities, quota, recent scans and saved sites in **one** request.
10. `returnTo` is constrained to a same-origin path.
11. Guest scans can be attached to an account at sign-in, but only rows with no owner.

## Non-goals

- **No roles or permissions.** Every account is one user with a plan. Teams-tier roles are a future feature and nothing anticipates them.
- **No analytics dashboard.** The account area shows plan, scans remaining, recent scans, saved sites, upgrade and sign out. Per the launch plan: do not build a dashboard before usage is proven.
- **No account deletion endpoint.** The cascade exists in the schema; the action is manual support until someone asks.
- **No "remember me", API keys, or organizations.**

## Acceptance

- [x] `safeReturnPath` rejects absolute and protocol-relative URLs — `router.test.ts`
- [x] The OAuth state cookie parses correctly, including dots in the return path — `router.test.ts`
- [x] `capabilities` drives limits rather than the plan name — `plans.test.ts`
- [ ] A session survives a round trip and expires on schedule — **needs an integration test against D1**
- [ ] Sign-in twice with the same WorkOS id produces one `users` row — **needs an integration test against D1**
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
