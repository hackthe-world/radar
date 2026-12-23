# Radar GEO / AI-Search Analysis

**Site:** https://radar.hackthe.world  
**Audit date:** 2026-08-17  
**GEO readiness:** **28/100**

This is a readiness assessment, not a measured citation-frequency score.

## Score

| Criterion | Weight | Score | Evidence |
|---|---:|---:|---|
| Citability | 25 | 6 | Clear rendered FAQs, but no sourced self-contained answer blocks or unique cited facts |
| Structural readability | 20 | 8 | Good rendered H1/H2/H3 structure; raw crawler HTML has empty `<main>` and no headings |
| Multi-modal content | 15 | 4 | OG image and interactive UI exist; no rendered content image, video, chart, figure, or semantic table |
| Authority/entity signals | 20 | 2 | Contact exists; no byline, credentials, dates, sources, external profiles, `sameAs`, or schema |
| Technical accessibility | 20 | 8 | Bots are allowed, but primary content requires JS; `/llms.txt` is false; RSL/schema absent |
| **Total** | **100** | **28** | |

## Platform readiness

| Platform | Score | Assessment |
|---|---:|---|
| Google AI Overviews | 27/100 | Crawlable shell and sitemap, but public route content/canonicals are weak and no index evidence was available |
| ChatGPT Search | 24/100 | OpenAI crawlers are allowed; raw content, entity evidence, and citations are weak |
| Perplexity | 22/100 | PerplexityBot is allowed; community validation and source attribution were not discovered |
| Bing Copilot | 25/100 | Generic access and sitemap are positive; server-readable content and discoverable brand evidence are weak |

## Primary GEO blocker

Raw responses for `/`, `/stats`, and `/plus` are the same SPA shell: homepage title, homepage canonical, zero H1 elements, and an empty `<main>`. A JavaScript-capable browser later renders:

- Homepage: “See what your site exposes. Fix what matters.”
- Stats: “How the web is scoring.”
- Plus: “Go deeper on websites you own.”

AI retrieval systems that do not execute JavaScript receive navigation, footer text, metadata, and embedded data—not the visible product explanation, checks, FAQ, stats, or Plus copy. Pre-rendering the three public routes is the highest-leverage GEO action.

## AI crawler access

The live `robots.txt` uses `User-agent: *` with `Allow: /`, then blocks `/scan/`, `/account`, and `/admin`. These crawlers inherit access to public marketing pages:

- GPTBot
- OAI-SearchBot
- ChatGPT-User
- ClaudeBot
- PerplexityBot
- CCBot
- `anthropic-ai`
- Bytespider
- `cohere-ai`

Bot-user-agent requests returned HTTP 200 on the homepage during the audit. This proves present access, not crawl history, indexation, or citation.

The current wildcard policy also permits training crawlers. Search access and training permission are separate choices. Keep search/retrieval bots available if visibility is the goal; decide training/licensing policy explicitly later.

## `llms.txt`, RSL, and structured discovery

### `llms.txt`

`https://radar.hackthe.world/llms.txt` returns `200 text/html` and the homepage shell. It is not an llms.txt file.

Serve a real `text/plain` document with:

- a one-sentence product definition;
- exact scope and limitations;
- canonical public pages;
- methodology and contact/security links;
- a few stable facts already supported on the site.

### RSL

No RSL `License:` directive, RSL HTTP `Link` header, or HTML licensing association was detected. RSL is lower priority than server-visible content, correct canonicals, and a real llms.txt. Decide the policy before adding markup.

Official references:

- https://rslstandard.org/guide/robots-txt
- https://rslstandard.org/rsl

### Structured data

No JSON-LD, Microdata, or RDFa was detected. Add a truthful server-visible graph for `Organization`, `WebSite`, and `WebApplication`; add `WebPage` to `/stats`. Use real `sameAs` URLs only.

## Passage-level citability

The homepage's best raw material is its FAQ, particularly:

- “What does Radar actually look at?”
- “Does a good grade mean my site is safe?”
- “Does Radar touch my website?”

The current answers are concise but mostly 1–37 words and are available only after JavaScript. Expand selected high-value sections into self-contained 134–167-word blocks that:

1. answer the question in the first 40–60 words;
2. state exact scope and limits;
3. cite primary standards when making technical claims;
4. carry a publication/updated date;
5. remain understandable when quoted without surrounding page context.

Do not pad every FAQ to a target length. One strong methodology block and one strong interpretation block are enough to start.

## Original-data opportunity

The stats route reported 87 graded websites, 40 F grades, and 21 D grades during the audit. The API already returned a `generatedAt` timestamp, but the page did not display it.

Turn `/stats` into citable original research by publishing:

- “as of” time;
- sample size;
- what counts as a graded site;
- sample-selection limitations;
- a semantic grade table;
- a short interpretation that avoids extrapolating the sample to the whole web.

This reuses existing data and is more valuable than manufacturing generic blog posts.

## Authority and brand signals

Exact public searches included:

- `"radar.hackthe.world"`
- `"HackTheWorld Radar"`
- `site:radar.hackthe.world`
- exact-domain searches scoped to Reddit, YouTube, LinkedIn, and Wikipedia
- generic tool intents such as “free website security scanner no sign up”

Observed results:

- No exact Radar/domain result was discovered in the available public-web search.
- Wikipedia's search API returned zero exact-domain or brand-variant matches.
- No exact Reddit, YouTube, or LinkedIn mention was discovered.
- Generic searches surfaced competitors such as rs0n.io and WebAudit, not Radar.

These searches are incomplete. “Not discovered” does not prove that a URL is not indexed or that no private/unindexed mention exists.

Do not create a promotional Wikipedia article. First build independent evidence through a useful demo, a real operator/company entity, a launch case study, authentic community participation, and eventual independent reviews.

## Highest-impact changes

1. Pre-render `/`, `/stats`, and the chosen indexable form of `/plus` with full body/head content.
2. Fix `/stats` canonical and route metadata; noindex `/plus` until it represents a real product page.
3. Serve a real `/llms.txt` and stop machine-readable extensions from falling through to the SPA.
4. Add truthful server-visible `Organization`, `WebSite`, `WebApplication`, and stats `WebPage` JSON-LD.
5. Publish dated Methodology and make `/stats` a sourced, timestamped, semantically structured original-data page.
6. Create a small number of extractable, source-backed answer blocks.
7. Earn independent brand/entity evidence before pursuing Wikipedia or volume content.
8. Decide AI-training licensing and RSL after the discovery foundation is fixed.

## Limitations

- No Radar Google Search Console property, Bing Webmaster Tools, GA4, CrUX, backlink database, DataForSEO, or LLM mention tracker was available.
- Public exact-match and `site:` searches are incomplete.
- No live ChatGPT, Perplexity, Copilot, or Google AI Overview citation test was available.
- Bot responses prove current access only.

