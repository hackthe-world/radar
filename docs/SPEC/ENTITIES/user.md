---
updated: 2026-08-01
owner: backend
tests:
  - tests/unit/plans.test.ts
---

# User

## Meaning

Radar's projection of a Clerk identity. Clerk knows who this person is, how they
proved it, and whether they are currently signed in; this row records what Radar
has decided about them — their plan and what they own.

## Fields

| Field | Type | Visibility | Notes |
|---|---|---|---|
| `id` | text | private | Radar's own id. Returned to the owner only. |
| `clerk_user_id` | text | **server-only** | The identity. Unique. Never exposed. |
| `email` | text \| null | private | Cached from Clerk's Backend API. NULL when a lookup failed. Display only. |
| `name` | text \| null | private | Cached from Clerk |
| `plan` | text | private | `free` \| `plus` \| `team`. Radar's own state. |
| `created_at` | integer | private | Epoch seconds |
| `last_seen_at` | integer \| null | server-only | Doubles as the profile-cache timestamp |

No field is public. A user is only ever returned to themselves, by
`GET /api/me`.

## Lifecycle

**Created** on the first request carrying a valid Clerk token for an unknown
`sub`. There is no registration step to keep in sync with sign-in.

**Refreshed** at most once a day: email and name are re-read from Clerk's
Backend API when `last_seen_at` is older than 24 hours. The session token
carries no email, which is why this cache exists at all.

**Plan changes** by direct update to this row. There is no upgrade endpoint —
there is nothing to charge yet.

**Deleted** manually, cascading to scans and saved sites.

## Server-only rules

1. **`clerk_user_id` is the identity. Email is not.** Clerk allows an address to move between users, and matching on email would attach a session to the wrong account.
2. **`email` is indexed but deliberately not `UNIQUE`.** See rule 1.
3. **Never trust a client-supplied plan.** Plan is read from this row on every request, never from a token, cookie or request body.
4. **Clerk never sets `plan`.** It owns identity; Radar owns entitlement. A Clerk organization membership must not silently grant Plus.
5. **No credential material is ever stored here** — no password, no MFA state, no Clerk token. If a field like that appears in a diff, something has gone badly wrong.
6. **A failed profile lookup must not blank a good value.** The refresh keeps the cached email when Clerk returns nothing.

## Related

- `scans` — delete cascades; guest scans have no owner
- `saved_sites` — delete cascades
- `plus_reservations` — `user_id` is set to null on delete, so the reservation survives as demand data
