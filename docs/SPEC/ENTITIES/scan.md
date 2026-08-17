---
updated: 2026-07-31
owner: backend
tests:
  - tests/unit/plans.test.ts
  - tests/unit/scoring.test.ts
---

# Scan

## Meaning

One security assessment of one website at one moment. A scan is immutable: it
records what was true when it ran. Re-scanning creates a new scan; it never
updates an old one, because a report someone shared must not silently change
under them.

## Fields

| Field | Type | Visibility | Notes |
|---|---|---|---|
| `id` | text | public | Opaque 12-char id, also the report URL. Unguessable. |
| `user_id` | text \| null | server-only | `null` = guest scan. Never exposed; `isOwner` is returned instead. |
| `target_host` | text | public | Hostname scanned |
| `target_url` | text | public | Normalised https origin |
| `score` | integer | public | 0–105, against a denominator of 100 |
| `grade` | text | public | S+ … F |
| `engine_version` | text | public | Which scanner produced this |
| `report_json` | text | **private** | The complete `ScanReport`. Redacted per viewer plan on read. |
| `created_at` | integer | public | Epoch seconds |
| `expires_at` | integer \| null | public | `null` = permanent, which is how every row is written |

## Lifecycle

**Created** by `POST /api/scan`, after quota is claimed, always with
`expires_at = NULL`. Immutable thereafter except for two fields: `user_id` may go
from `null` to a user when a guest claims it at sign-in, and `expires_at` may be
set or cleared by its owner through `PATCH /api/scan/:id/expiry`.

**Expires** at `expires_at`, which is null unless the owner asked for one — and
only a plan with `temporaryLinks` may ask. Expiry is enforced on read against the
stored timestamp; rows are not deleted when they expire, which is what lets an
owner clear an expiry they regret.

**Deleted** when the owning user is deleted (cascade). Guest scans are never
cleaned up automatically — a retention job is a known future need, recorded in
`POLICIES.md`.

## Server-only rules

1. **Store the complete report, always.** Redaction is a read-time transform. Storing a redacted report would mean upgrading to Plus could not reveal detail on scans already run.
2. **`report_json` is never returned raw.** Every read goes through `redactForPlan`.
3. **Expiry is a property of the row, not of whoever is reading it.** `permanent` in the API response comes from `expires_at`, never from the viewer's plan — otherwise a shared link would describe its own lifetime differently to each person who opened it.
4. **`user_id` never leaves the Worker.** The API returns `isOwner: boolean`.
5. **A scan can only be claimed if `user_id IS NULL`.** Guessing an id cannot steal someone else's scan.
6. **Reports are readable by link, by anyone.** That is the sharing feature, not an oversight. Depth follows the *viewer's* plan, so a shared link never leaks Plus detail to a guest.

## Related

- `users` — optional owner; delete cascades
- `scan_quota` — one scan consumes one unit before this row is written
