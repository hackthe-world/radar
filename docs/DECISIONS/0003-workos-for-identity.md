# 0003 — WorkOS owns identity, Radar owns the session

**Date:** 2026-07-31
**Status:** accepted

## Context

Radar needs sign-in for accounts, saved sites and history. The first
implementation was magic links: a token table in D1, HMAC-hashed tokens,
single-use consumption, and transactional email through a provider.

That is a credential system. It works, and it is a permanent liability — token
expiry, replay, enumeration, rate limiting, email deliverability, and eventually
MFA, OAuth providers and password reset, all owned by a team whose product is a
header scanner.

The owner directed the switch to WorkOS.

## Decision

**WorkOS AuthKit owns identity. Radar owns the session.**

WorkOS handles sign-up, sign-in, verification, password reset, OAuth providers
and MFA. Radar renders no auth form and never sees a password.

After the code exchange, Radar issues **its own** opaque session cookie backed by
a D1 row. WorkOS access and refresh tokens are **never stored and never sent to
the browser**. The only WorkOS value kept is the session id (`sid` from the
access token), because global sign-out needs it.

Integration is three HTTP calls in `lib/workos.ts`, not the Node SDK — the SDK
pulls in Node built-ins that are not worth the compatibility surface in Workers.

The `login_tokens` table and the Resend mailer were deleted, not deprecated. No
migration was needed: nothing had been deployed.

## Business reason

Auth is table stakes that users never praise and always notice when it breaks.
Every hour spent on token expiry semantics is an hour not spent on the scanner,
which is the only part of Radar anyone will pay for.

Keeping Radar's own session layer, rather than storing WorkOS JWTs in cookies,
means the plan and quota system is untouched by the swap, sessions work
identically offline in local dev, and a WorkOS outage does not sign out existing
users — only new sign-ins fail, and **scanning is unaffected entirely**, which is
the part guests use.

## Impact

**Easier:** MFA, Google and GitHub sign-in, and password reset become dashboard
toggles rather than sprints. No email infrastructure at all.

**Harder:** sign-in now depends on a third party being up, and local development
needs a WorkOS redirect URI registered for `localhost:8787`. Scanning still works
offline.

**New required config:** `WORKOS_CLIENT_ID` and `WORKOS_API_KEY` secrets, and
`${PUBLIC_BASE_URL}/api/auth/callback` registered in the WorkOS dashboard. It is
compared by exact string — a trailing slash breaks sign-in. See `GOTCHAS.md`.

**To undo:** replace `lib/workos.ts` and `routes/auth.ts`. `sessions`, `users`,
plans and quota are unaffected — that separation is the point.
