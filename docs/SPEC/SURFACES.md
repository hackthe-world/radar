---
updated: 2026-07-31
owner: product
---

# Surfaces

Every page, error state and shareable artifact, with the job it does and the one
action it drives.

API routes are specified separately in `docs/SPEC/API.md` and drift-checked
against the router by `scripts/check-surfaces.mjs`. This file covers the
**frontend** surfaces, which do not exist yet — it is the build list.

## Pages

| Path | Goal | Primary action | Status |
|---|---|---|---|
| `/` | Get a stranger to scan their own site in under ten seconds | Domain input → Scan | to build |
| `/scan/:id` | Deliver the report, then name the specific limit hit | Create a free account / Get remediation | to build |
| `/account` | Show plan, scans left, recent scans, saved sites | Reserve Plus | to build |
| `/plus` | Convert intent into a reservation | Reserve early access | to build |
| `/about-the-scanner` | Answer "is this safe to run?" — the URL is in Radar's own User-Agent, so operators who see it in their logs land here | Scan | to build |

`/signin` is **not** a page. Sign-in is `<a href="/api/auth/start">` and AuthKit
renders the form. Anything at `/signin` would be a second front door to keep in
sync.

## Homepage sections

In order, per the launch plan:

1. **Hero** — headline, domain input, scan button, terminal-inspired identity, visible example score and grade. No login required, and say so.
2. **Checks overview** — HTTPS and TLS, security headers, CSP, cookies, CORS, exposed files, scripts and dependencies. Build from `GET /api/catalogue`, not a hardcoded list.
3. **Example report** — score, grade, warning count, passed checks, one expanded finding with evidence.
4. **How it works** — enter a domain, Radar scans it, get a shareable report.
5. **Why Radar** — catch risky configuration, understand findings, share with developers or clients.
6. **Free vs Plus** — basic scan vs advanced discovery, monitoring, alerts, permanent reports. Frame Plus as depth, never as unlocking the basics.
7. **FAQ** — scan safety, scan scope, link expiry, failed scans, certification limits, ownership verification. Order per `docs/INTENT/CONVERSION.md`.
8. **Final CTA** — repeat the input and the scan action.

## Report page

Contains: domain, score, grade, finding summary counts, category filters,
individual findings, evidence, technology detection, scan metadata, expiry
notice.

- Findings arrive in report order — preserve it. Optional severity sort: `critical > high > medium > low > info`.
- Category filters come from `finding.category`: transport, headers, csp, cookies, content, cors, disclosure.
- `report.score.total` and `.grade` are authoritative. Never recompute from `points.earned`.
- Expiry notice states the real time and the reason — guest 24h, free 48h, Plus permanent.
- When `limits.remediationGuidance` is false, show the fix panel **locked, not absent**. A user cannot want what they cannot see.

## States that are not the happy path

Each of these is a real surface. Design them, do not let them default.

| State | Trigger | Must show |
|---|---|---|
| Scanning | `POST /api/scan` in flight, 2–12s | Real progress. A bare spinner reads as a hang by 8 seconds. |
| Invalid target | `400 invalid_target` | `message` inline under the input — it is already specific |
| Unreachable site | `201` with `https_enabled` failed | A **report**, not an error. The site not answering over HTTPS is the finding. |
| Quota exceeded | `429 quota_exceeded` | `limit` and `resetsAt`. For guests this is the sign-up moment. |
| Report expired | `410 report_expired` | "This link expired" + re-scan button. Never a 404. |
| Report not found | `404` | Plain not-found with a scan input |
| Turnstile failed | `403 turnstile_failed` | Reset the widget, ask for one retry |
| Sign-in failed | redirect to `/?authError=…` | One short message + retry link. Never the raw code. |
| Signed out | after `POST /api/auth/signout` | Confirm, then follow `logoutUrl` if present |
| Offline / 5xx | `scan_failed`, `internal_error` | Radar owns it: "The scan could not be completed. Please try again." |

## Shareable artifacts

**Report link** — `radar.hackthe.world/scan/:id`. The core loop: a developer
scans, sends the link to whoever owns the site. Anyone with the link can read it;
depth follows the *viewer's* plan.

**OG preview** — a report link pasted into Slack should show the domain, score
and grade. Not built. It needs a dynamically generated image; treat it as a
first-class surface when built, because it is what makes sharing work.

**PDF report** — a Plus feature. Not built.

## Not being built now

Scheduled scans, alert configuration, scan comparison timelines, team management,
audit logs, billing. All are Plus or Teams features gated behind demand — see
`docs/DECISIONS/0004-plus-launches-as-early-access.md`. Do not ship UI that
implies they exist.
