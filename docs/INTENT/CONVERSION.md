---
updated: 2026-07-31
owner: product
---

# Conversion

## The funnel

```
lands on homepage
   ↓  types a domain, hits Scan          ← no account, no friction
sees a report with a score and a grade
   ↓  hits a limit that matters to them
creates a free account
   ↓  wants remediation, advanced discovery or exports
reserves Plus early access
```

The free scan is the marketing. Anything that delays a stranger from seeing
their own score is working against the product.

## First ten seconds

Someone who has never heard of Radar lands on the homepage. They must, without
scrolling or reading:

1. See a domain input and a scan button
2. Understand this scans *their* website
3. Believe it is free and needs no account

That is it. The headline (**See what your site exposes. Fix what matters.**)
carries the promise; the input carries the action. Anything competing with the
input above the fold is in the way.

## Surface jobs

| Surface | Job | Primary action |
|---|---|---|
| Homepage hero | Get a stranger to scan without thinking | Domain input → Scan |
| Checks overview | Prove the scan is substantive, not a toy | Scroll to example report |
| Example report | Show what they get before they wait for it | Scan your own |
| How it works | Remove "is this safe to run?" doubt | Scan |
| Free vs Plus | Frame Plus as depth, not as unlocking the basics | Reserve early access |
| FAQ | Kill the three objections that stop a scan | Scan |
| Report page | Deliver the value, then name the specific limit hit | Create a free account |
| Account | Show plan, scans left, history, saved sites | Reserve Plus |
| Plus page | Convert intent into a reservation | Reserve early access |

## The three objections

Handle these in the FAQ, in this order. They are what actually stops a scan.

1. **"Is this safe to run on my site?"** — Yes. Radar sends normal GET requests, the same as a browser. It never attacks, never submits forms, never brute-forces paths. It identifies itself as `RadarScanner/1.0` in your logs.
2. **"What does it actually check?"** — 18 checks across HTTPS and transport, security headers, CSP, cookies, CORS, page content and information disclosure. The full list with point values is at `/api/catalogue`.
3. **"Do I need to prove I own the site?"** — Not for a basic scan; it only reads what any visitor can see. Paid discovery features do require verification.

Then: link expiry, what happens when a scan fails, and the explicit statement
that Radar is not a certification.

## Where upgrades are earned

Never interrupt a scan to sell. The pitch lands *after* the user has value in
hand, and it names the specific thing they are missing.

| Moment | Prompt |
|---|---|
| Report has failing findings, guest/free | "Remediation guidance shows how to fix each one" — with the fix panel visibly locked, not absent |
| `limits.evidenceWithheld > 0` | "7 details hidden" — the real number, from the API |
| Guest report page | "This link expires in 24 hours. A free account keeps it for 48 and saves your history." |
| Quota exceeded, guest | "Guest scans are limited to 5 per day. A free account gets 10." |
| Free user saves a 4th site | "Your plan saves 3 websites. Plus saves 25." |

Every one of these is a real limit the backend actually enforced, reported in the
API response. None of them are invented urgency — see `docs/INTENT/COPY.md`.

## What would break this

- A sign-up wall before the first scan. The free scan *is* the funnel.
- A scan that feels like it hung. It takes 2–12 seconds; show real progress.
- A locked report. Guests see their full score, grade and every finding — only *depth* is gated.
- Fake scarcity. `GET /api/plus/status` returns the real remaining seats; use that number.
