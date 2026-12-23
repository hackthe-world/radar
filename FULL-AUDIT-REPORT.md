# Radar Full SEO/GEO Audit

**Site:** https://radar.hackthe.world  
**Audit date:** 2026-08-17  
**Scope:** public production site, public crawl surfaces, rendered pages, repository cross-check, technical SEO, content, schema, performance, images, SXO, and GEO  
**Mode:** read-only; no code, data, account, or production configuration changed

## Executive summary

**SEO health score: 50/100**  
**GEO readiness score: 28/100**  
**Business type:** free browser-based website security scanning tool

Radar has a strong product-shaped homepage, valid crawl-control files, HTTPS, excellent lab LCP/TBT, clear limitations copy, and a real interactive tool. The root problem is delivery: the three public marketing URLs are implemented as one client-rendered SPA shell. A crawler initially receives an empty `<main>`, no headings, homepage metadata, and the homepage canonical on every route. `/stats` and `/plus` are therefore in the sitemap while simultaneously declaring that `/` is canonical.

This single architectural behavior causes most of the audit's SEO and GEO loss. The smallest durable fix is to pre-render only the public routes already in the sitemap while keeping the existing JavaScript for interaction and the existing single Worker/ASSETS deployment.

## Weighted score

| Category | Weight | Category score | Weighted points |
|---|---:|---:|---:|
| Technical SEO | 22% | 62/100 | 13.6 |
| Content quality | 23% | 57/100 | 13.1 |
| On-page SEO | 20% | 42/100 | 8.4 |
| Schema / structured data | 10% | 0/100 | 0.0 |
| Performance / CWV lab evidence | 10% | 84/100 | 8.4 |
| AI-search readiness | 10% | 28/100 | 2.8 |
| Images | 5% | 80/100 | 4.0 |
| **Overall** | **100%** |  | **50.3 → 50/100** |

The score is an audit rubric, not a Google metric. Field CWV, indexation, traffic, and backlink data were unavailable.

## Top five critical or high-impact issues

1. **Critical — public route content is absent from initial HTML.** `/`, `/stats`, and `/plus` return the same roughly 10.9 KB shell with an empty `<main>`, zero H1/H2 elements, and homepage metadata. Meaningful content requires JavaScript.
2. **Critical — `/stats` and `/plus` canonicalize to `/`.** Both are indexable, listed in the sitemap, and render unique content, but their source canonical is `https://radar.hackthe.world/`. Search engines can consolidate them into the homepage.
3. **High — unknown routes are soft 404s.** `/wall-of-fame`, `/not-real`, `/llms.txt`, and `/sitemap_index.xml` return HTTP 200. JavaScript turns unknown HTML routes into a noindex “Page not found” screen only after load.
4. **High — `/llms.txt` is a false success.** It returns `200 text/html` with the homepage SPA shell, not a valid `text/plain` file or a real 404.
5. **High — `/plus` is thin and premature for search.** It renders about 58 words and a reservation form for capabilities that are not built. Noindex it until it becomes a substantive product page.

## Top five quick wins

1. Pre-render the existing `/`, `/stats`, and `/plus` routes with route-specific body content and head metadata.
2. Make `/stats` self-canonical; noindex `/plus` for now; emit route-specific descriptions and social metadata.
3. Return real 404 responses for unknown paths and redirect trailing-slash/case variants to one preferred URL.
4. Serve a small real `/llms.txt` and prevent `.txt`/`.xml` requests from falling through to `index.html`.
5. Display `/stats`' existing `generatedAt` timestamp and add a short methodology/sample-bias note.

## Crawl and indexability

### Healthy signals

- `http://radar.hackthe.world/` redirects to HTTPS in one 301 hop.
- TLS was valid for `radar.hackthe.world` through 2026-11-07 at audit time.
- HSTS is present: `max-age=31536000; includeSubDomains; preload`.
- `robots.txt` returns `200 text/plain`, allows public crawling, blocks `/scan/`, `/account`, and `/admin`, and points to the sitemap.
- `sitemap.xml` returns valid XML and lists `/`, `/stats`, and `/plus`.
- CSP, `nosniff`, Referrer-Policy, Permissions-Policy, and COOP are present.
- The sitemap excludes private scan reports and account/admin pages.

### Problems

| Finding | Severity | Evidence | Impact |
|---|---|---|---|
| Empty server `<main>` | Critical | Same shell and zero headings on public routes before JS | Weak discovery, slower/less reliable indexing, severe GEO loss |
| Cross-route homepage canonical | Critical | `/stats` and `/plus` canonical point to `/` | Search engines may ignore both route URLs |
| Soft 404s | High | Arbitrary paths return HTTP 200 | Crawl waste and poor URL-quality signals |
| Duplicate variants | Medium | `/stats/`, `/plus/`, `/STATS`, `//stats`, and query variants are not normalized | Duplicate URL surface |
| Client-only noindex | Medium | account/scan/unknown routes start `index, follow`; JS later changes it | Non-JS crawlers never see the exclusion |
| Robots/noindex tension | Medium | blocked paths cannot reliably expose their JS noindex to crawlers | A disallowed URL can still appear as a URL-only result if linked |
| No `lastmod` | Low | Sitemap has only `changefreq` and `priority` | Missed useful freshness signal; existing values are largely ignored |

For private report routes, indexing protection is a security property. Use an HTTP-level policy and test it without JavaScript; do not weaken the current privacy boundary merely to satisfy a crawler.

## URL-level on-page findings

| URL | Current evidence | Verdict |
|---|---|---|
| `/` | HTTP 200; self-canonical; 43-character title; 110-character description; about 672 rendered words; one H1; logical H2/H3; no schema | Strongest page; target phrase “website security scanner” is absent from title/H1 |
| `/stats` | HTTP 200; JS title “Live grade distribution — Radar”; canonical `/`; homepage description/social metadata; about 159 rendered words | Valuable original data undermined by canonical and JS-only delivery |
| `/plus` | HTTP 200; JS title “Plus early access — Radar”; canonical `/`; homepage description/social metadata; about 58 rendered words | Thin reservation page; noindex until the product surface exists |
| `/account` | HTTP 200; about 40 rendered words; JS noindex; robots disallow | Correctly absent from sitemap; make exclusion HTTP-visible |
| `/wall-of-fame` | HTTP 200; JS “Page not found”; noindex after JS | Not a live route; should return 404 |
| `/scan/<id>` | Initial `index, follow`; robots disallow; client later noindexes | Privacy-sensitive; needs HTTP-level verification |

All three marketing routes repeat the homepage description, Open Graph title/description/URL, and Twitter title/description in source HTML.

## Content, E-E-A-T, and search intent

### What works

- The homepage is a real tool page: input above the fold, free scan, no login, fast-result promise, score preview, check coverage, plans, and FAQs.
- Copy is unusually clear about limitations: Radar reports public configuration and does not certify safety.
- `/stats` exposes aggregate original data without naming scanned domains.
- Forms are clearly labelled, contact information exists, and the product is usable without an account.
- The rendered homepage has a clean heading hierarchy and six direct FAQ answers.

### What is missing

- No About, Methodology, Privacy, Terms, data-handling, correction, or update-policy page.
- No named operator/expert, credentials, publication dates, primary-source citations, or external authority links.
- No case study or worked methodology showing how findings are produced and bounded.
- `/stats` does not expose its existing freshness timestamp or sample limitations.
- No supporting educational/content cluster for security headers, cookies, CORS, CSP, or interpreting a Radar score.

At audit time `/stats` reported 87 graded websites, including 40 F grades and 21 D grades. The API returned `generatedAt: 2026-08-17T16:13:09Z`, but the rendered page did not show it.

The sampled “website security scanner” result set was tool-first. Radar matches that intent well, but its title and H1 do not name the category. A truthful candidate title is `Free Website Security Scanner — Radar`.

The sampled “website security monitoring” intent expects a working dashboard, alerts, pricing, screenshots, and proof. `/plus` does not meet that expectation yet, which supports noindexing rather than inventing content for unbuilt capabilities.

## Structured data

**Coverage: 0 of 3 sitemap URLs.** No JSON-LD, Microdata, or RDFa was detected.

Recommended truthful markup:

- Homepage: one JSON-LD `@graph` containing `Organization`, `WebSite`, and `WebApplication`.
- `/stats`: `WebPage`, a visible `dateModified` based on the existing API timestamp, and a plain-language description of the aggregate method.
- Add `sameAs` only for real official profiles.

Do not add invented ratings, reviews, prices, credentials, offers, or Plus capabilities. Do not add `FAQPage` merely for a Google enhancement; Radar is not in the limited government/health eligibility set.

## Performance and Core Web Vitals

PageSpeed's public API returned quota-exhausted, so Lighthouse 13.4.1 was run locally against production. These are lab measurements, not CrUX field data.

| Metric | Mobile lab runs | Desktop lab runs | Assessment |
|---|---:|---:|---|
| Performance score | 87–88 | 95–96 | Good |
| FCP | 1.0–1.1 s | 0.3 s | Good |
| LCP | 1.1–1.7 s | 0.35–0.6 s | Good |
| TBT | 40–50 ms | 0 ms | Good; not a field INP measurement |
| CLS | 0.245–0.252 | 0.13 | Poor mobile; needs improvement desktop |
| Transfer | about 1.32–1.35 MiB | about 1.32 MiB | Heavy for a small landing page |

Mobile loaded roughly 46 requests / 1.35 MB; about 32 requests / 1.30 MB were third-party, chiefly two Turnstile challenge instances and Clerk. Lighthouse estimated about 93 KB of unused Clerk JavaScript.

Primary shift sources were the footer, proof row, dynamic terminal content, and Turnstile. Pre-rendering the page body removes the largest empty-shell shift. Then reserve stable widget space and load Clerk/Turnstile only when their flows need them, while retaining server-side verification.

Lighthouse logged an inline-script CSP violation associated with edge/challenge behavior, producing a best-practices score of 92. Identify the exact injected script before changing policy; do not weaken CSP to remove a console warning.

Hashed CSS, `app.js`, and `og.png` currently use `max-age=0, must-revalidate`. Immutable fingerprints should receive long-lived immutable caching; keep HTML revalidated.

## Images and accessibility-related SEO

- The 1200×630 OG image resolves and has declared dimensions and alt text.
- Favicon and Apple touch icon resolve.
- No rendered content images were present, so no missing image-alt failures were found.
- `lang="en"`, a skip link, semantic header/main/footer, one rendered H1 per real page, and labelled form controls are present.
- Lighthouse accessibility scored 100 on the homepage.
- Several small brand/footer targets and inputs were below the recommended 44–48 px touch target.
- The grade ladder should be a semantic list or table with a caption, not only nested visual `<div>`/`span` elements.

## GEO summary

**Readiness: 28/100.** AI crawlers are permitted, but the initial response does not expose the content they need to quote.

- Citability: 6/25
- Structural readability: 8/20
- Multi-modal content: 4/15
- Authority/entity signals: 2/20
- Technical accessibility: 8/20

No exact Radar/domain result was discovered in the available public-web, Reddit, YouTube, LinkedIn, or Wikipedia checks. This is a discoverability finding, not proof of zero indexation or zero private mentions.

See `GEO-ANALYSIS.md` for platform scores, crawler access, brand evidence, and recommendations.

## Measurement limitations

- Google Search Console was connected, but it exposed only two unrelated unverified `inds.space` properties; no Radar property was available.
- No GA4, Bing Webmaster Tools, CrUX, DataForSEO, backlink database, keyword-volume database, or LLM mention tracker was available.
- Public `site:` and exact-match searches are incomplete and cannot prove indexation absence.
- No live ChatGPT, Perplexity, Copilot, or Google AI Overview citation-frequency test was available.
- PSI returned HTTP 429; Lighthouse results are one-run lab evidence and can vary.
- Authenticated account content and private scan-report data were intentionally not audited.
- The local checkout was on `master`, two commits behind `origin/master`; live production responses are the source of truth in this report.
- The collaborative browser could navigate the site but its snapshot operation failed; headless Chrome/Lighthouse and raw HTTP were used for rendered/raw comparisons.

## Evidence sources

- Live site: https://radar.hackthe.world/
- Robots: https://radar.hackthe.world/robots.txt
- Sitemap: https://radar.hackthe.world/sitemap.xml
- Security contact: https://radar.hackthe.world/.well-known/security.txt
- False-success llms path: https://radar.hackthe.world/llms.txt
- Wikipedia exact-domain check: https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=%22radar.hackthe.world%22&format=json&origin=*
- RSL specification: https://rslstandard.org/rsl

