---
updated: 2026-08-01
owner: backend
---

# Auth

## Model

**Clerk owns identity and the session. Radar owns entitlement.**

Clerk handles sign-up, sign-in, password reset, email verification, social
providers and MFA, and it owns the session itself: ClerkJS sets a `__session`
cookie on this origin containing a short-lived JWT.

Radar's entire job is to verify that token and decide what the account may do.
It issues no cookie, stores no session, and hosts no auth endpoint.

See `docs/DECISIONS/0006-clerk-owns-the-session.md`.

## Roles

There are none. Every account is a single user with a plan. Teams-tier roles are
a future feature and no code anticipates them — inventing a role model before
there is a team to model is how a permission system becomes wrong before it is
used.

| Actor | Is |
|---|---|
| Guest | No valid token. Effective plan `guest`. |
| User | Valid Clerk token. Plan is `free`, `plus` or `team`. |

`plans.ts` is the only place a capability is decided. Routes ask
`capabilitiesFor(actor.plan)`, never `if (plan === 'plus')`.

## Verification

Every request that is not `/api/health` or `/api/catalogue` runs `resolveActor`:

1. Read the token — `Authorization: Bearer` first, then the `__session` cookie.
   Clerk's custom frontend domain does not set a Radar-origin session cookie,
   so the frontend obtains `Clerk.session.getToken()` and sends the bearer
   header explicitly; the cookie remains a fallback for same-origin setups.
2. Verify the RS256 signature.
   - With `CLERK_JWT_KEY` set: **networkless**, against the PEM public key.
   - Without it: against Clerk's JWKS, fetched once per isolate and cached by `kid`.
3. Assert the claims: `alg` is RS256, `exp` is present and future, `nbf` has
   passed, `sub` is present, and `azp` — when Clerk includes it — is one of our
   own origins.
4. Upsert the local `users` row keyed on `sub`.

Clock skew tolerance is 5 seconds, matching Clerk's own SDK.

### Why `azp` matters

A single Clerk instance can serve several applications. Without the `azp` check,
a token minted for a different one of them would authenticate here. The accepted
list contains only `PUBLIC_BASE_URL`'s origin. Local development must set that
variable to `http://localhost:8787`.

### Invalid token ≠ error

An expired, malformed or foreign token is treated as **no token**: the request
continues as a guest. A stale tab should still be able to run a public scan
rather than hitting a 401 on something that never needed auth.

A genuine outage is different. If Clerk is unreachable while fetching JWKS, that
throws — silently downgrading a paying user to guest limits would be worse than
a clear error.

## Account lifecycle

**Created** on the first request carrying a valid token for an unknown `sub`.
There is no registration step to keep in sync with sign-in.

**Identified** by `clerk_user_id`. Email is a cached display value and must never
decide who someone is — Clerk allows an address to move between users.

**Profile refresh.** The session token carries no email, so it is fetched from
Clerk's Backend API when the row is created and at most once a day after that.
The steady state costs one indexed D1 read and no network call. A failed lookup
leaves the cached value alone rather than overwriting a good email with null.

**Plan** is Radar's own state. Clerk never sets it, and a Clerk organization
membership must not silently grant Plus.

**Deleted** manually, cascading to scans and saved sites.

## Sign-out

Entirely client-side: Clerk's `signOut()`. Radar has no session to destroy, so
there is no endpoint. The token stops verifying as soon as Clerk revokes it and
its short lifetime expires.

## Guest scan claiming

Someone scans as a guest, then signs in. The frontend calls
`POST /api/scans/claim` with the scan ids from that browser session.

Only rows where `user_id IS NULL` are claimable, so knowing an id cannot take a
scan away from whoever already owns it. The worst case is claiming an unowned
scan whose id you already knew — the same access the link already grants.

## What does not exist

- Roles, permissions, organizations
- Radar-issued sessions, cookies or signing secrets
- API keys or machine authentication
- Auth endpoints of any kind
- Account deletion via the UI
