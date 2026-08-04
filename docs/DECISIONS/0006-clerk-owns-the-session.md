# 0006 — Clerk owns the session, not just the identity

**Date:** 2026-08-01
**Status:** accepted. Supersedes 0003.

## Context

`0003` put WorkOS in charge of identity while Radar kept its own session: an
opaque cookie backed by a `sessions` row, an OAuth start endpoint, a callback
that exchanged a code, and a sign-out that revoked both sides.

The owner switched the provider to Clerk. That is not a drop-in swap, because
Clerk's model is different in a way worth taking advantage of: ClerkJS sets a
`__session` cookie on your own origin containing a short-lived JWT, and the
backend's whole job is to verify it. There is no code to exchange and no
callback to host.

Keeping Radar's session layer on top of that would have meant two session
systems stacked on each other, with two expiries to reason about and a sign-out
that has to unwind both.

## Decision

**Clerk owns identity and the session. Radar owns entitlement.**

Radar issues no cookie, stores no session, and hosts no auth endpoint. Every
request verifies Clerk's token — networkless when `CLERK_JWT_KEY` is set,
otherwise against a JWKS cached per isolate.

The `sessions` table is dropped rather than left empty. `users` is keyed by
`clerk_user_id` and caches email and name, refreshed from Clerk's Backend API
at most once a day.

`@clerk/backend` is not used: it targets Node-ish runtimes and carries far more
surface than the two operations this Worker needs. `lib/clerk.ts` is the entire
integration, written against the same contract the SDK targets — the PEM-to-JWK
transform is byte-for-byte what Clerk's own code does.

Guest-scan claiming moves from a query-string hack on the OAuth return path to
an explicit `POST /api/scans/claim`.

## Business reason

Auth is table stakes nobody praises and everybody notices when it breaks. The
less of it Radar owns, the less of it can break.

Concretely this removed a session table, three endpoints, a CSRF nonce cookie,
an open-redirect guard on a live path, and a signing secret — while adding
password reset, MFA and social sign-in as dashboard toggles.

The steady-state cost is also lower: a signed-in request now costs one JWT
verification and one indexed D1 read, with no network call at all.

## Impact

**Easier:** the frontend agent gets sign-in by mounting a Clerk component. No
redirect choreography, no `returnTo` handling, no auth endpoints to call.

**Harder:** Radar can no longer revoke a session server-side without a Clerk API
call, and sign-out is entirely client-driven. Acceptable — Clerk sessions are
short-lived and refresh through Clerk.

**Different failure mode:** if Clerk is down, existing sessions fail *closed*
once their token expires, where the WorkOS design would have kept them alive.
Scanning is unaffected either way, which is the part guests use.

**Migration:** `0002_clerk_identity.sql` drops `sessions` and recreates `users`.
Destructive and safe — no account had been created under WorkOS.

**To undo:** replace `lib/clerk.ts` and `auth.ts`. Plans, quota, scans and saved
sites never referenced the provider, which is why this swap touched six files
and not thirty.
