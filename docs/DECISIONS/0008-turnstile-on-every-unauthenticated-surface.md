---
updated: 2026-08-02
owner: backend
status: accepted
---

# 0008 — Turnstile on every unauthenticated surface

## Context

Three things on Radar can be driven by a script with no account:

1. `POST /api/scan` — the product itself. Abuse here turns Radar into someone
   else's reconnaissance tool, which `docs/INTENT/NORTH.md` lists as a boundary.
2. `POST /api/plus/reserve` — a database write keyed on an email address.
   Unprotected, the early-access list fills with noise and the real signal
   (who actually wants this) is gone.
3. Account creation — Clerk's sign-up.

The Turnstile *verification* has existed in `backend/src/lib/turnstile.ts` since
the first backend commit, wired into (1) and (2) and gated behind
`REQUIRE_TURNSTILE`. What did not exist was anything in the browser that could
produce a token, so the flag could never be turned on.

## Decision

**Render a Turnstile widget on all three, and serve the site key from
`GET /api/catalogue`.**

The site key is a Worker var (`TURNSTILE_SITE_KEY`), not a value compiled into
the frontend. It is public — it identifies the widget to the browser — but
serving it from the API means rotating the widget in the Cloudflare dashboard
does not require a frontend rebuild, and there is exactly one copy of it.

`GET /api/catalogue` also returns `turnstile.required`, mirroring
`REQUIRE_TURNSTILE`. The frontend uses it to decide whether a missing token
should block submission or be sent as best-effort. Without it the frontend would
need its own copy of the enforcement flag, and the two would eventually disagree.

For account creation, `POST /api/auth/challenge` verifies a token before the
frontend opens Clerk's UI.

## The honest limit on the account-creation gate

`POST /api/auth/challenge` protects **Radar's account-creation UI**. It does not
protect Clerk. Clerk hosts sign-up; a bot that talks to Clerk's Frontend API
directly never touches this Worker, and no code in this repository can change
that.

The control that covers Clerk's own surface is Clerk's built-in bot protection —
which is Turnstile as well — enabled in the Clerk dashboard under
**User & Authentication → Attack protection**. It is a dashboard setting, not
code, so it cannot live in this repo and cannot be enforced by CI.

Both are wanted. Neither replaces the other. This is written down because a gate
that only *looks* like protection is worse than none: it invites someone to
consider the problem solved.

## Consequences

- `REQUIRE_TURNSTILE` must not be `"true"` while `TURNSTILE_SITE_KEY` is unset.
  The Worker would reject every guest scan for a missing token while the
  frontend, having no key, renders no widget to produce one. Guarded by
  `tests/unit/turnstile.test.ts`.
- Turnstile tokens are single-use. Every form resets its widget after a submit,
  successful or not, or the second attempt fails with a consumed token.
- A blocked or unreachable `challenges.cloudflare.com` degrades to no widget
  rather than a dead form. When enforcement is on the server still refuses and
  says why; when it is off nothing is lost.
- The Plus form and the scan form send the token in the request body; the
  sign-in gate posts it separately, because there is no Radar request to attach
  it to — opening Clerk's modal is a client-side action.
