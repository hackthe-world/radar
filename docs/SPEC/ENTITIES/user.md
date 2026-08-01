---
updated: 2026-07-31
owner: backend
tests:
  - tests/unit/plans.test.ts
---

# User

## Meaning

Radar's projection of a WorkOS identity. WorkOS knows who this person is and how
they proved it; this row records what Radar has decided about them — their plan
and what they own.

## Fields

| Field | Type | Visibility | Notes |
|---|---|---|---|
| `id` | text | private | Radar's own id. Returned to the owner only. |
| `workos_user_id` | text | **server-only** | The identity. Unique. Never exposed. |
| `email` | text | private | Cached from WorkOS, refreshed each sign-in. Display only. |
| `name` | text \| null | private | Cached from WorkOS |
| `plan` | text | private | `free` \| `plus` \| `team`. Radar's own state. |
| `created_at` | integer | private | Epoch seconds |
| `last_login_at` | integer \| null | server-only | |

No field is public. A user is only ever returned to themselves, by
`GET /api/me`.

## Lifecycle

**Created** on first successful sign-in. There is no registration step to keep in
sync with sign-in.

**Updated** on every sign-in: email and name are refreshed from WorkOS, so a
change there propagates without a sync job.

**Plan changes** by direct update to this row. There is no upgrade endpoint —
there is nothing to charge yet.

**Deleted** manually, cascading to sessions, scans and saved sites.

## Server-only rules

1. **`workos_user_id` is the identity. Email is not.** WorkOS allows an address to change, and two rows could briefly share one during a migration. Matching on email would attach a session to the wrong account.
2. **`email` is unique-indexed only for lookup, deliberately not `UNIQUE`.** See rule 1.
3. **Never trust a client-supplied plan.** Plan is read from this row on every request, never from a cookie, token or request body.
4. **WorkOS never sets `plan`.** It owns identity; Radar owns entitlement. A WorkOS organization membership must not silently grant Plus.
5. **No password, MFA state or credential material is ever stored here.** If a field like that appears in a diff, something has gone badly wrong.

## Related

- `sessions` — delete cascades
- `scans` — delete cascades; guest scans have no owner
- `saved_sites` — delete cascades
- `plus_reservations` — `user_id` is set to null on delete, so the reservation survives as demand data
