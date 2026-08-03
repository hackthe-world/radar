---
updated: 2026-08-03
owner: product
---

# Feature matrix

Every feature the Notion spec ("📡 Radar", Storefront Audit) names, against what
is actually running in production. This file exists because there was no single
place to answer "what does Radar do today?" — `NORTH.md` states intent,
`SPEC/FEATURES/*` covers three areas, and `GET /api/catalogue` is authoritative
but only for checks and plan limits.

**Status key**

| | |
|---|---|
| **Shipped** | Live in production and verified |
| **Gap** | The spec expects it now and it is missing |
| **Roadmap** | The spec marks it as a paid feature; deliberately not built — see `DECISIONS/0004` |

Verified against production 2026-08-03.

---

## Scan engine — complete

All 19 checks the spec lists are implemented. Nothing missing.

| Spec check | Status | Points |
|---|---|---|
| HTTPS enabled | Shipped | 5 |
| HTTP redirects to HTTPS | Shipped | 5 |
| Basic redirect-chain problems | Shipped | 5 |
| HSTS | Shipped | 10 |
| Content Security Policy | Shipped | 20 |
| Weak CSP rules (`unsafe-inline`, `unsafe-eval`, wildcards, broad sources) | Shipped | 10 |
| Secure cookie configuration | Shipped | 15 |
| Clickjacking (`frame-ancestors` or `X-Frame-Options`) | Shipped | 5 |
| `X-Content-Type-Options` | Shipped | 5 |
| Referrer Policy | Shipped | 5 |
| Mixed HTTP/HTTPS content | Shipped | 10 |
| Dangerous CORS configuration | Shipped | 5 |
| Permissions Policy | Shipped | +5 bonus |
| `X-XSS-Protection` status | Shipped | informational |
| Subresource Integrity | Shipped | informational |
| `security.txt` | Shipped | informational |
| Directory-listing detection | Shipped | informational |
| Server and framework header leakage | Shipped | informational |
| Hosting, CDN, server, framework detection | Shipped | informational |

**12 scored + 6 informational = 18 findings**, 100 base + 5 bonus, S+ → F.
Base-score table and grade bands match the spec exactly, enforced by
`tests/unit/scoring.test.ts`.

## Plans — Guest and Free complete, Plus is a reservation

| Spec feature | Guest | Free | Plus | Teams | Status |
|---|---|---|---|---|---|
| Scans per day | 5 | 10 | 25 | Custom | Shipped |
| Homepage security scan | ✓ | ✓ | ✓ | ✓ | Shipped |
| Security score and grade | ✓ | ✓ | ✓ | ✓ | Shipped |
| Basic pass/fail findings | ✓ | ✓ | ✓ | ✓ | Shipped |
| Detailed evidence | Limited | Limited | ✓ | ✓ | Shipped |
| Remediation guidance | — | — | ✓ | ✓ | Shipped |
| Saved websites | — | 3 | 25 | Custom | Shipped |
| Scan history | — | 10 | ∞ | ∞ | Shipped |
| Permanent report links | — | — | ✓ | ✓ | Shipped |
| Multi-page crawling | — | — | 25 pages | Custom | Roadmap |
| API endpoint discovery | — | — | ✓ | ✓ | Roadmap |
| Admin / login-path discovery | — | — | ✓ | ✓ | Roadmap |
| `.env`, `.git`, backup-file discovery | — | — | ✓ | ✓ | Roadmap |
| API key and secret exposure detection | — | — | ✓ | ✓ | Roadmap |
| TLS certificate details | — | — | ✓ | ✓ | Roadmap |
| Certificate expiry tracking | — | — | ✓ | ✓ | Roadmap |
| TLS protocol enumeration | — | — | ✓ | ✓ | Roadmap |
| TLS cipher analysis | — | — | ✓ | ✓ | Roadmap |
| Scheduled scans | — | — | Daily/weekly | Custom | Roadmap |
| Score-drop alerts | — | — | ✓ | ✓ | Roadmap |
| New-finding alerts | — | — | ✓ | ✓ | Roadmap |
| Certificate-expiry alerts | — | — | ✓ | ✓ | Roadmap |
| Security regression tracking | — | — | ✓ | ✓ | Roadmap |
| Scan comparison / history timeline | — | — | ✓ | ✓ | Roadmap |
| Webhook integrations | — | — | Basic | Advanced | Roadmap |
| PDF reports | — | — | ✓ | ✓ | Roadmap |
| JSON and CSV exports | — | — | ✓ | ✓ | Roadmap |
| Client-ready reports | — | — | ✓ | ✓ | Roadmap |
| Remove Radar branding | — | — | ✓ | ✓ | Roadmap |
| Bulk domain scanning | — | — | Limited | Custom | Roadmap |
| Shared workspace | — | — | — | ✓ | Roadmap |
| Team members | — | — | — | Custom | Roadmap |
| Roles and permissions | — | — | — | ✓ | Roadmap |
| Audit logs | — | — | — | ✓ | Roadmap |
| Custom scan limits and scope | — | — | — | ✓ | Roadmap |
| Support | — | — | Email | Priority/SLA | Roadmap |
| Billing | — | — | Monthly | Contract | Roadmap |

`capabilities.advancedDiscovery` and `capabilities.exports` already exist in
`plans.ts` and are served by `/api/catalogue`, so the frontend can gate on them
before any of the work above lands. They are `true` for Plus and read by nothing
yet.

**The `team` plan is a placeholder.** It is in `PLANS` with capabilities, but
there is no way for an account to become one, and no workspace, member, role or
audit-log concept exists anywhere.

## Surfaces — complete

| Spec item | Status |
|---|---|
| Hero: headline, domain input, terminal identity, example findings, no login | Shipped |
| Checks overview | Shipped — built from `/api/catalogue`, not hardcoded |
| Example report | Shipped |
| How it works | Shipped |
| Why Radar | Shipped |
| Free vs Plus preview | Shipped |
| FAQ | Shipped |
| Final scan CTA | Shipped |
| `/scan/:id` — domain, score, grade, summary, filters, findings, evidence, technology, metadata, expiry | Shipped |
| Guest 24h / Free 48h / Plus permanent link expiry | Shipped |
| Account: plan, scans remaining, recent scans, saved websites, upgrade, sign out | Shipped |
| Plus reservation: email, domain, intended use, customer type, most-wanted feature | Shipped |
| 25-seat onboarding limit | Shipped — real count from `/api/plus/status` |
| Report sharing: copy link / Web Share | Shipped 2026-08-03 — the north star had no surface behind it until this |
| Operator dashboard at `/admin` | Shipped 2026-08-03 — not in the spec; see below |

## Product analytics — added beyond the spec

The Notion spec does not ask for analytics. It was built anyway, because the
spec's own success criteria are unmeasurable without it and the first real
decision Radar faces is whether to keep going.

| Capability | Status |
|---|---|
| Visitors, page views, per-day trend | Shipped — no cookie, no third-party script |
| Scans started / completed / blocked, with the reason for each refusal | Shipped |
| Report views, split by whether the viewer ran the scan | Shipped — the shareable-link loop, measured |
| Report shares (`copy_link` / `native_share`) | Shipped |
| Sign-in started → account created | Shipped |
| Plus reservations by customer type, and every most-wanted-feature answer verbatim | Shipped |
| Grade distribution and median score of scanned sites | Shipped — tells us whether the scoring is calibrated or everything is an F |
| Referrers and countries | Shipped |
| Conversion rates between each step | Shipped |
| Cross-day retention (is the same person back next week?) | **Deliberately impossible** — the visitor identifier rotates nightly. Measuring it means accounts, not tracking. See `DECISIONS/0009`. |

`docs/INTENT/METRICS.md` is the contract; `backend/src/lib/analytics.ts` is the
executable copy of it.

## Gaps — spec expected these now

All closed as of 2026-08-03 except the check-count divergence, which is an
owner decision rather than an oversight.


| Gap | Where it is written | Status |
|---|---|---|
| `robots.txt` | `QUALITY.md` rule 9 | Fixed 2026-08-03 |
| `sitemap.xml`, marketing pages only | `QUALITY.md` rule 8 | Fixed 2026-08-03 |
| Report pages `noindex` | `QUALITY.md` rule 7 — "the most important rule here" | Fixed 2026-08-03 |
| OG and Twitter meta tags | `QUALITY.md` rule 5 | Fixed 2026-08-03 |
| `/.well-known/security.txt` | `QUALITY.md` rule 10 | Fixed 2026-08-03 — `security@radar.hackthe.world`, routed through the email-filter Worker to `mailbox@mx.inds.space` |
| Report page title pattern | `QUALITY.md` rule 1 | Fixed 2026-08-03 — `RADAR \| <domain> security audit` |
| OG image, 1200×630 | `QUALITY.md` rule 4 | Fixed 2026-08-03 — generated by `scripts/build-og-image.mjs` from `content/home.json`. Rerun `npm run build:og` when hero copy changes. |
| **Hero claims "40+ security checks"; Radar runs 18** | Notion spec, Hero: *"do not claim 40+ until that many checks actually exist"* | **Open by owner decision**, 2026-08-03. See `INTENT/COPY.md`. Closes by adding checks. |

## Not gaps — deliberate

Billing, crawling, TLS detail, secret scanning, scheduled scans, alerts and
exports are demand-gated. Plus is a reservation list, not a subscription. The
spec says so and `DECISIONS/0004` records why: collect reservations before
building every paid workflow.
