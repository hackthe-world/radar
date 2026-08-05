# 0010 — No grade without a page

**Date:** 2026-08-05
**Status:** accepted

## Context

Radar graded whatever came back from the target. That is fine until the target
declines to serve a page.

`www.amazon.com` answers Radar with **HTTP 202 and an empty body** — CloudFront
bot mitigation. With a Chrome user agent it returns 2007 bytes and no `<title>`;
with Radar's user agent, zero bytes. No user agent gets the homepage, including
one sending the full set of `Sec-Fetch-*` headers a browser sends.

Radar scored that stub **44/105, grade F**, and the damage ran in both
directions:

- Every header check failed — `hsts`, `csp_present`, `csp_strength`,
  `clickjacking`, `x_content_type_options`, `referrer_policy`,
  `permissions_policy` — **0/60**, for want of headers a stub was never going to
  carry.
- The checks that pass on an **absence** of evidence awarded full marks:
  `cookies` 15/15 ("the homepage sets no cookies, so there are no cookie flags
  to get wrong") and `mixed_content` 10/10 ("every resource loads over HTTPS").
  **25 points for a response containing nothing.**

`meta.notes` was empty. The only status warning fired on `>= 500`, so a 202
sailed through and the report was silently confident.

This is the sequel to the 2026-07-31 gotcha where an unreachable site scored 30
points. That was fixed by guarding checks on `https.reachable`. The guard does
not catch this case, because the fetch **succeeded**.

The same shape hits Cloudflare's "Just a moment", Akamai and PerimeterX
interstitials, and anything answering 403 or 429 to a scanner. It is not rare.

## Decision

**A grade is a claim about a website. Radar makes none when it never received
one.**

`ScanReport.outcome` is `graded` or `unscannable`. It is `unscannable` when:

- nothing answered over HTTPS (`unreachable`), or
- the response was not a page (`no_page_served`): any status other than 200, or
  a 200 whose body is empty.

An unscannable report keeps its findings — they honestly describe what came
back, and they are what makes a scan debuggable. What is withheld is the claim
that any of it describes the site: no grade, no summary tallies, **and no score
card or share buttons**.

`score` and `grade` stay populated and stay `NOT NULL` in the database.
Consumers branch on `outcome`, never on the score.

## Why the share card is the deciding argument

A warning in `meta.notes` does not travel. The score card renders a score and a
grade and nothing else, so an F earned by a bot wall would go to Twitter with
the caveat stripped off. Suppressing the grade at the source is the only fix
that survives the image leaving the page.

## Consequences

- Migration `0004` adds `scans.outcome`. Existing rows default to `graded`,
  which is knowingly wrong for some of them; backfilling would mean re-running
  every scan, and the public ladder self-corrects as hosts are re-scanned.
- `readGradeDistribution` filters to `outcome = 'graded'` **inside** the window
  function, so a host whose latest scan hit a bot wall falls back to its most
  recent real grade rather than dropping off `/stats` entirely.
- Sites behind aggressive bot protection can no longer be graded by Radar at
  all. That is the honest answer, not a limitation to work around: defeating bot
  protection to produce a grade would make Radar a tool for evading exactly the
  control it is supposed to be measuring.
- A site that returns a non-200 homepage — a 404 at `/`, a maintenance 503 — is
  now ungraded rather than graded badly. This is intended.

## Alternatives rejected

**Warn but keep grading.** Cheap, and leaves the actual harm untouched: the
warning is what gets dropped when the card travels.

**Detect challenge pages by body signature** (`Just a moment`, `captcha`,
`Attention Required`). A blocklist of vendor strings that needs updating every
time a vendor changes copy, and it misses Amazon entirely — an empty body
contains no signature. Status plus emptiness catches the same cases without the
maintenance.

**Retry with a browser user agent.** Does not work — verified against Amazon
with full Chrome headers — and pretending not to be a scanner is the wrong
posture for a tool whose own `/about-the-scanner` page tells sites how to
identify it.
