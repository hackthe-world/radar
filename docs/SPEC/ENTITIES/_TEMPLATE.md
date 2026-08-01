---
updated: YYYY-MM-DD
owner: backend
tests:
  - tests/unit/example.test.ts
---

# <Entity name>

## Meaning

What this represents in the real world, not what columns it has.

## Fields

| Field | Type | Visibility | Notes |
|---|---|---|---|
| | | public / private / server-only | |

**Visibility** is the contract. `public` may appear in an API response.
`private` goes only to the owner. `server-only` never leaves the Worker.

## Lifecycle

Created when → changed by → deleted when.

## Server-only rules

Invariants the client must never be trusted to maintain.

## Related

Other entities, and what happens to them on delete.
