---
updated: 2026-07-31
owner: product
---

# North

## What Radar is

A website security scanner. Enter a domain, get a security score, a grade, and a
list of findings you can act on. The basic scan is free and needs no account.
Paid plans add deeper discovery, monitoring, alerts, history and exports. Report
links are permanent for everyone, free scans included.

Public at `radar.hackthe.world`.

## Who it is for

- Developers and agencies who want a fast, honest read on a site's security posture
- Freelancers who need a report they can hand to a client without editing it
- Site owners who know "we should check this" but not what to check

## Who it is not for

- Anyone needing a compliance certificate. Radar certifies nothing.
- Anyone wanting a penetration test. Radar reads publicly visible configuration; it does not attack.
- Security teams wanting a full vulnerability management platform.

## Must never

These are product boundaries, not preferences. Breaking one is a bug, not a
feature request.

1. **Never claim more than was proven.** Radar reports publicly visible configuration. It never says "secure", "compliant", "hacker-proof" or "pentested". `docs/INTENT/banned-words.txt` enforces this in CI and it fails the deploy.
2. **Never attack a target.** GET and HEAD only. No authentication testing, no injection probing, no business-logic testing, no brute-forced paths. Directory probes are limited to paths the scanned page already links to.
3. **Never become a request-forgery proxy.** `scanner/target.ts` blocks private ranges, loopback, cloud metadata and internal hostnames — on the target *and every redirect hop*.
4. **Never show a score the user cannot understand.** Every finding says what was observed and why it matters, in plain language.
5. **Never let a paywall change a fact.** Plans change how much *detail* a report shows. The score, the grade and the list of findings are identical on every plan.
6. **Never run active discovery against a site the customer has not verified.** Paid discovery features are limited to domains the customer owns or is authorized to test.

## The score

100 base points across 12 checks, plus 5 bonus points for a valid
`Permissions-Policy`.

**Radar always scores out of 100.** The bonus is not folded into the
denominator — it sits on top, so a site that sets a `Permissions-Policy` scores
101–105 *out of 100*. Breaking 100 is the signal that somebody went past the
baseline on purpose, and printing 105/105 would spend that signal to say
"complete", which every site clearing the base checks already is.

| Check | Points |
|---|---|
| HTTPS enabled | 5 |
| HTTP redirects to HTTPS | 5 |
| Redirect-chain safety | 5 |
| HSTS | 10 |
| Content Security Policy present | 20 |
| CSP strength and weak-rule checks | 10 |
| Secure cookie configuration | 15 |
| Clickjacking protection | 5 |
| `X-Content-Type-Options` | 5 |
| Referrer Policy | 5 |
| Mixed-content protection | 10 |
| Dangerous CORS configuration | 5 |
| **Base total** | **100** |
| Permissions-Policy (bonus) | +5 |

Six more checks are reported without points: `X-XSS-Protection`, Subresource
Integrity, `security.txt`, directory listing, server/framework disclosure, and
technology detection. They are often the most actionable part of a report, but
they do not move a score — a site should not be punished for a deprecated header
or rewarded for a file that costs nothing to publish.

| Grade | Score |
|---|---|
| S+ | 101–105 |
| S | 93–100 |
| A | 85–92 |
| B | 75–84 |
| C | 65–74 |
| D | 50–64 |
| F | 0–49 |

Only a site that clears everything *and* takes the bonus reaches S+. That is the
point of the bonus.

Enforced by `backend/src/scanner/scoring.ts` and
`tests/unit/scoring.test.ts`. The table above and that file cannot disagree
without failing CI.

## Plans

| | Guest | Free | Plus | Teams |
|---|---|---|---|---|
| Scans per day | 5 | 10 | 25 | Custom |
| Score, grade, findings | Yes | Yes | Yes | Yes |
| Detailed evidence | Limited | Limited | Yes | Yes |
| Remediation guidance | No | No | Yes | Yes |
| Saved websites | — | 3 | 25 | 250 |
| Scan history | — | Last 10 | Unlimited | Unlimited |
| Report links | Permanent | Permanent | Permanent | Permanent |
| Can give a link an expiry | No | No | Yes | Yes |
| Advanced discovery, monitoring, alerts, exports | No | No | Yes | Yes |

Source of truth: `backend/src/plans.ts`. `GET /api/catalogue` serves it, so the
pricing page never keeps a second copy.

## Launch shape

**Now:** guest scanning, sign-in, the account area, Plus as an early-access
reservation list capped at the first 25 users.

**Not now, on purpose:** billing, multi-page crawling, TLS certificate details,
secret scanning, scheduled scans, alerts, PDF export.

Collect reservations before building every paid workflow. Add billing when
people are ready to pay for what they reserved. Do not build a full analytics
dashboard before usage proves it is needed.

See `docs/DECISIONS/0004-plus-launches-as-early-access.md`.
