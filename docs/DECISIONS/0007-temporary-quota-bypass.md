# 0007 — A temporary quota bypass header

**Date:** 2026-08-01
**Status:** accepted. **Time-limited — remove before public launch.**

## Context

The daily scan quota works, and that is the problem during prototyping. Guests
get 5 scans per UTC day keyed on IP, which is correct for the product and means
roughly five minutes of end-to-end testing locks the operator out until
midnight UTC.

That already happened once: verifying the first production deploy consumed the
day's allowance and left a code path confirmed by reading rather than running.

The alternatives were worse. Raising the guest limit changes the product to suit
the developer. Disabling quota in production removes the abuse control that lets
Radar be a public unauthenticated scanner at all. An `ENVIRONMENT` check does
not help, because the thing that needs exercising *is* production.

## Decision

A `QUOTA_BYPASS_TOKEN` secret. A request presenting it in the
`X-Radar-Quota-Bypass` header skips the daily limit. Comparison is
constant-time; a missing or empty secret disables the mechanism entirely, so an
environment that never sets it cannot be bypassed at all.

Bypassed scans still read and report the real quota state, and
`quota.bypassed: true` appears in the response. Every bypass is logged with
`quotaBypassed: true` on the `scan_completed` event.

**This is scaffolding with an expiry date.** It comes out before public launch,
in the same change that turns Turnstile on.

## Business reason

Being able to exercise the real production path is worth more right now than a
limit that only constrains the person building the thing. The product has no
users yet, so the abuse surface this protects is currently hypothetical, while
the testing friction is not.

Making it a secret rather than a flag means the bypass is unavailable to anyone
who does not hold it, and revoking it is deleting one secret — no deploy needed.

## Impact

**Easier:** end-to-end verification against production without burning a real
user's allowance or waiting for a UTC day boundary.

**Risk accepted:** anyone holding the token has unlimited scans. Scoped by being
a secret, constant-time compared, logged on every use, and revocable instantly.

**Removal checklist**, to run before public launch:

1. Delete `QUOTA_BYPASS_TOKEN` from the Worker's secrets
2. Delete `bypassesQuota` and its call sites in `backend/src/routes/scan.ts`
3. Remove `QUOTA_BYPASS_TOKEN` from `env.ts` and `docs/ENGINEERING/ENV.md`
4. Remove the bypass section from `docs/SPEC/API.md`
5. Mark this decision superseded

Step 1 alone makes the bypass inert, which is the point of gating it on the
secret being present.
