# Radar SEO/GEO Action Plan

**Based on:** `FULL-AUDIT-REPORT.md` and `GEO-ANALYSIS.md`  
**Principle:** fix the shared delivery root cause first; preserve one Worker, one `wrangler.toml`, the ASSETS binding, zero runtime dependencies, and private-report safety.

## P0 — indexing foundation

### 1. Pre-render only the public routes

**Routes:** `/`, `/stats`, and `/plus`  
**Effort:** medium  
**Impact:** critical

Use the existing Astro build to emit initial HTML for the three public routes. Keep the current JavaScript for forms, live stats, navigation, and hydration. Do not create another deployable or Pages project.

Each response must contain, without JavaScript:

- the route's visible H1 and primary copy;
- a unique title and meta description;
- a self-canonical when indexable;
- route-specific Open Graph and Twitter metadata;
- the intended robots directive;
- any route-specific JSON-LD.

**Acceptance checks**

```powershell
curl.exe -sS https://radar.hackthe.world/       # contains homepage H1
curl.exe -sS https://radar.hackthe.world/stats  # contains stats H1 + self-canonical
curl.exe -sS https://radar.hackthe.world/plus   # contains Plus H1 + intended robots policy
```

### 2. Make HTTP routing tell the truth

**Effort:** small–medium  
**Impact:** high

- Return HTTP 404 for unknown routes instead of serving the SPA shell.
- Redirect `/stats/` to `/stats` and `/plus/` to `/plus` with one permanent hop.
- Normalize case and duplicate-slash variants.
- Prevent unknown `.txt`, `.xml`, and `.json` paths from falling through to `index.html`.
- Preserve `/scan/`, `/account`, and `/admin` privacy boundaries.

**Acceptance checks**

```powershell
curl.exe -sS -o NUL -w '%{http_code}' https://radar.hackthe.world/not-real
curl.exe -sS -o NUL -w '%{http_code} %{redirect_url}' https://radar.hackthe.world/stats/
curl.exe -sS -o NUL -w '%{http_code} %{content_type}' https://radar.hackthe.world/sitemap_index.xml
```

Expected: `404`, one redirect to `/stats`, and `404` for the missing XML path.

### 3. Fix index policy and canonicals

**Effort:** small  
**Impact:** critical

- `/`: self-canonical, index/follow.
- `/stats`: self-canonical, index/follow.
- `/plus`: default recommendation is `noindex, follow` until Plus is a substantive product page; remove it from the sitemap while noindexed.
- Private/account/admin/report routes: make exclusion visible at HTTP response time and add automated checks. Treat report index prevention as security-sensitive.

Do not remove private-route controls simply so a crawler can observe a tag. Choose an HTTP-level policy that preserves the repository's privacy contract.

## P1 — machine-readable meaning and performance

### 4. Serve a real `/llms.txt`

**Effort:** small  
**Impact:** high GEO

Return `200 text/plain; charset=utf-8` with:

- Radar's one-sentence purpose and limits;
- canonical links to `/`, `/stats`, Methodology, Privacy, and contact/security pages;
- key facts that are already true;
- no scan-report URLs, secrets, invented claims, or unbuilt Plus features.

### 5. Add minimal truthful JSON-LD

**Effort:** small  
**Impact:** medium

- Homepage: `Organization`, `WebSite`, and `WebApplication` in one `@graph`.
- Stats: `WebPage` with visible `dateModified` and methodology.
- Add `sameAs` only when official profiles exist.

Validate the emitted source HTML, not only the browser DOM.

### 6. Make `/stats` citable

**Effort:** small  
**Impact:** high GEO/content

Reuse the existing API data:

- display `generatedAt` as an “as of” timestamp;
- show sample size;
- explain what gets counted and what the sample does not represent;
- render grade data as a semantic table/list;
- add one 134–167-word self-contained methodology/interpretation block;
- cite relevant primary standards where claims depend on them.

### 7. Reduce CLS and third-party startup work

**Effort:** medium  
**Impact:** medium

1. Pre-render the main content so the footer is not initially placed under an empty `<main>`.
2. Reserve stable dimensions for proof/terminal and Turnstile areas.
3. Do not initialize two Turnstile challenge instances before the user needs a form; retain server-side validation.
4. Defer Clerk on pages/flows that do not require sign-in.
5. Investigate the blocked edge/challenge inline script; keep CSP strong.

**Success target:** mobile CLS `<0.10`, no functionality regression, and materially less than the current ~1.35 MiB initial transfer.

### 8. Correct caching by asset type

**Effort:** small  
**Impact:** low–medium

- Fingerprinted CSS/images: long-lived `immutable` caching.
- Versioned app JavaScript: fingerprint it, then cache immutably.
- HTML and live data: keep short/revalidated policies.

## P2 — authority and discoverability

### 9. Add the minimum trust pages

**Effort:** medium  
**Impact:** medium

Create concise, indexable pages for:

- About/operator identity;
- Methodology and scoring boundaries;
- Privacy/data handling;
- Terms/responsible use.

Link them from the footer. Use named ownership, dates, corrections, and primary sources where truthful.

### 10. Align homepage intent

**Effort:** small  
**Impact:** medium

Test a title such as `Free Website Security Scanner — Radar` and include the category phrase naturally in the H1 or opening copy. Preserve the existing limitation language and avoid certification claims.

### 11. Build evidence before profiles

**Effort:** ongoing  
**Impact:** high GEO over time

- Publish a useful product demo on an official YouTube channel.
- Establish a real operator/company LinkedIn entity.
- Publish a launch case study and participate authentically in relevant communities.
- Seek independent reviews/comparisons after the product is public and stable.
- Do not create a promotional Wikipedia article; earn independent reliable coverage first.

### 12. Decide AI-training licensing separately from AI-search access

**Effort:** small policy decision  
**Impact:** low until core issues are fixed

Keep OAI-SearchBot, ChatGPT-User, ClaudeBot, and PerplexityBot accessible if discovery is desired. Decide separately whether GPTBot, CCBot, Bytespider, `anthropic-ai`, and other training crawlers should be allowed. Add RSL only after the licensing decision.

## Verification sequence

1. Run the repository's required gates: `npm run typecheck`, `npm test`, `npm run validate`.
2. Crawl every sitemap URL with JavaScript disabled and verify unique content/head metadata.
3. Assert 404s, redirect normalization, content types, robots directives, and private-route HTTP headers.
4. Validate JSON-LD and the XML sitemap.
5. Re-run mobile and desktop Lighthouse; require mobile CLS `<0.10`.
6. Add and verify `radar.hackthe.world` in Search Console, submit the sitemap, and inspect `/`, `/stats`, and `/plus` according to the chosen policy.
7. Establish a baseline for indexed pages, impressions, queries, CWV field data, and AI citations; reassess after 28–56 days.

## Explicitly skipped

- No new runtime dependency.
- No second Worker, Pages project, or separate frontend deployment.
- No blog/content factory before the indexability foundation works.
- No schema for ratings, prices, credentials, or unbuilt Plus features.
- No production changes or deployment as part of this audit.

