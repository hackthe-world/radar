# 0002 — Observation and judgement are separate

**Date:** 2026-07-31
**Status:** accepted

## Context

The obvious way to write a scanner is one function per check that fetches what
it needs and returns a verdict. It reads well and it is easy to add to.

It also means: N checks make N requests to the same page, every check needs a
mocked network to test, a slow target multiplies its cost by the number of
checks, and two checks can disagree because they fetched at different moments.

Radar runs 18 checks. At one request each, a scan would be 18 round trips
against someone else's server.

## Decision

Two phases.

`collect.ts` makes **every** network request one scan needs — at most 12,
bounded by timeout and body size — and produces a `ScanContext`: the headers, the
cookies, the HTML, the redirect chain, the CORS probe, everything observed.

Every function in `checks/` is a **pure function of that `ScanContext`**. No
check calls `fetch`. A check that needs new evidence gets it added to the
collection phase.

## Business reason

A scan is the product, and its two qualities are "fast" and "correct".

Fast: 12 bounded requests instead of 18+ unbounded ones, with a predictable
worst case that fits the Worker's request budget.

Correct: every check is testable from a literal, so
`tests/unit/checks.test.ts` covers nonce-protected CSP, `SameSite=None` without
`Secure`, reflected CORS origins and passive-vs-active mixed content — the exact
cases where a naive scanner publishes a confidently wrong finding — in
milliseconds, with no fixture server.

Being politely quiet on other people's infrastructure also matters for a tool
whose User-Agent shows up in their logs.

## Impact

**Easier:** testing, obviously. Also consistency — every check sees the same
moment in time, so two findings can never disagree about what the page sent.

**Harder:** a new check needing new evidence is a two-file change. This is the
intended friction: it forces the question "what does this cost on every scan?"
before the request is added.

**To undo:** you would not. If a future check genuinely needs conditional
fetching, add a second collection pass rather than letting checks reach for the
network.
