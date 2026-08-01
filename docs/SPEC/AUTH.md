---
updated: 2026-07-31
owner: backend
---

# Auth

## Model

**WorkOS owns identity. Radar owns the session.**

WorkOS AuthKit handles sign-up, sign-in, password reset, email verification,
OAuth providers and MFA. Radar renders no auth form and never sees a password.
What Radar owns is the session that results: an opaque cookie backed by a D1 row.

See `docs/DECISIONS/0003-workos-for-identity.md`.

## Roles

There are none. Every account is a single user with a plan. Teams-tier roles and
permissions are a future feature and no code anticipates them — inventing a role
model before there is a team to model is how a permission system becomes wrong
before it is used.

| Actor | Is |
|---|---|
| Guest | No session. Effective plan `guest`. |
| User | Valid session. Plan is `free`, `plus` or `team`. |

`plans.ts` is the only place a capability is decided. Routes ask
`capabilitiesFor(actor.plan)`, never `if (plan === 'plus')`.

## Flow

```
  browser                Radar Worker                 WorkOS
     │                        │                          │
     ├── GET /api/auth/start ─►│                          │
     │                        │ set radar_oauth cookie   │
     │◄──── 302 ──────────────┤ (nonce + returnTo)       │
     ├──────────────────────────────────────────────────►│  AuthKit hosted UI
     │                        │                          │  (password, OAuth, MFA)
     │◄─────────────────── 302 with ?code&state ─────────┤
     ├── GET /api/auth/callback ►                        │
     │                        │ state == cookie nonce?   │
     │                        ├── POST /authenticate ───►│
     │                        │◄── user + access_token ──┤
     │                        │ upsert user, create session
     │◄──── 302 to returnTo ──┤ set radar_session cookie │
```

## Session rules

| Rule | Value |
|---|---|
| Cookie | `radar_session`, `HttpOnly`, `SameSite=Lax`, `Secure`, `Path=/` |
| Lifetime | 30 days, absolute — no sliding renewal |
| Storage | `sessions.id` is the HMAC of the token under `SESSION_SECRET` |
| Validation | Every request that is not `/api/health` or `/api/catalogue` |
| Expired or unknown | Treated as **no cookie** — the request continues as a guest |

That last rule matters: a stale tab can still run a public scan instead of
hitting a 401 for something that does not need auth.

## Sign-out

`POST /api/auth/signout`:

1. Deletes the Radar session row
2. Revokes the WorkOS session server-side (best effort — a failure is logged, not surfaced; the user is already signed out of Radar)
3. Clears the cookie
4. Returns `logoutUrl` so the browser can finish global sign-out

## The `state` nonce

The `radar_oauth` cookie holds `<nonce>.<returnTo>` and lives 15 minutes.

- The `state` returned by AuthKit must equal the cookie nonce, compared in constant time. A mismatch is `?authError=state_mismatch`.
- `returnTo` comes from **our own cookie**, not the query string, and is constrained by `safeReturnPath` to a same-origin path. Absolute and protocol-relative URLs are replaced with `/`.
- `SameSite=Lax` is required. `Strict` would withhold the cookie on the callback, which is a cross-site top-level navigation, and sign-in would fail 100% of the time.

## Account lifecycle

**Created** on first successful sign-in. There is no separate registration step
to keep in sync with sign-in.

**Updated** on every sign-in — email and name are refreshed from WorkOS, so a
change there propagates without a sync job. `plan` is never touched by this;
that is Radar's own state and WorkOS has no opinion on it.

**Identified** by `workos_user_id`. Email is a cached display value and must
never be used to decide who someone is — WorkOS allows it to change.

**Deleted:** cascades to sessions, scans and saved sites. No endpoint exposes
this yet; it is a support action against D1.

## Guest scan claiming

Someone scans as a guest, then signs in. The scan ids ride in the return path:

```
/api/auth/start?returnTo=%2Fscan%2Fabc123%3Fclaim%3Dabc123
```

On callback, up to 20 ids are attached — but only rows where `user_id IS NULL`.
A scan already owned by someone cannot be stolen by guessing its id. The worst
case is claiming an unowned scan whose id you already knew, which is the same
access a link already grants.

## What does not exist

- Roles, permissions, organizations
- API keys or machine authentication
- Refresh-token rotation — Radar's session is its own, and WorkOS tokens are discarded after the exchange
- "Remember me" — sessions are always 30 days
- Account deletion via the UI
