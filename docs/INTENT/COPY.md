---
updated: 2026-07-31
owner: product
---

# Copy

## Voice

Direct, technical, unhyped. Radar tells a developer what it found and what to do
about it. It does not sell, congratulate, or hedge.

The tone target: a competent colleague reading your headers over your shoulder.
They would say "your CSP allows `unsafe-inline`, so an injected script still
runs." They would not say "we've identified an opportunity to strengthen your
security posture."

**Write like this**
> No Strict-Transport-Security header. A visitor's first request each session can
> still be downgraded to plain HTTP before any redirect fires.

**Not like this**
> ⚠️ Your site may be at risk! Enabling HSTS is a best practice that helps
> protect your users and strengthen your security posture.

The first sentence tells you what is wrong and why it matters. The second tells
you nothing and takes longer.

## Rules

1. **Say what was observed, then why it matters.** In that order, in one or two sentences.
2. **Never overclaim.** Radar reads publicly visible configuration. It does not certify, guarantee, or prove a site is safe. This is a legal boundary.
3. **No emoji in findings.** Status is already carried by `status` and `severity`; the UI renders it.
4. **No exclamation marks.** If a finding is serious, `severity: "critical"` says so.
5. **Second person for actions, third for observations.** "Send `X-Content-Type-Options: nosniff`." / "The site reflects any Origin it is given."
6. **Name the header, the directive, the flag.** Exact strings, in backticks. A developer should be able to copy them.
7. **Say the real consequence.** Not "may pose a risk" — "anyone on the network path can replace them and run their own code in the page."
8. **Admit uncertainty plainly.** "Radar could not complete the cross-origin probe, so CORS behaviour is unknown." Never guess and present it as a finding.
9. **Numbers as digits.** "5 scans per day", not "five".
10. **Sentence case for headings.** Not Title Case.

## Approved terms

| Use | Not |
|---|---|
| finding | issue, vulnerability, threat |
| scan | audit, assessment, penetration test |
| score / grade | rating, security level |
| report | analysis, assessment |
| sign in / sign out | login, log out, logout (as a verb) |
| website | site asset, web property |
| fix / remediation | mitigation strategy, action item |
| plan | tier, subscription level |
| Plus | Pro, Premium |

"Vulnerability" is reserved for things Radar actually proved. A missing header is
a misconfiguration, not a vulnerability, and calling it one is the exact
overclaiming this file exists to prevent.

## Banned words

`docs/INTENT/banned-words.txt` is the only list.
`scripts/check-banned-words.mjs` greps shipped copy against it, runs in
`npm run validate`, and **fails the deploy** on a hit.

Two categories:

- **Hype and filler** — "leverage", "seamless", "cutting-edge", "robust solution", "delve". These make a report harder to act on.
- **Overclaiming** — "bulletproof", "100% secure", "military-grade", "certified secure", "pentested". These are the dangerous ones. Radar has not pentested anything, and saying so is a legal problem.

If a banned term is genuinely the right word, change the file in the same PR and
say why. Do not work around the check.

## CTAs

| Surface | Primary |
|---|---|
| Homepage hero | **Scan** (next to the domain input) |
| Report, guest | **Create a free account** — link expiry is the reason, so say it |
| Report, free | **Get remediation guidance** — the specific thing they cannot see |
| Quota exceeded, guest | **Create a free account for 10 scans a day** |
| Plus section | **Reserve early access** — never "Buy" or "Upgrade"; there is no billing |

Every upgrade prompt names the *specific* thing the user is missing. Use
`limits.evidenceWithheld` from the report — "7 details hidden" is honest and
comes from the API. "Unlock more insights" is filler and would fail the check.

## Errors

Error `message` is rendered verbatim to users, so it is copy, not logging.

- Say what happened and what to do: "Guest scans are limited to 5 per day. Create a free account for more."
- Never expose internals — no stack traces, binding names, or upstream bodies.
- Never blame the user: "That does not look like a valid domain", not "You entered an invalid domain".
- Radar's own failures own it: "The scan could not be completed. Please try again."
