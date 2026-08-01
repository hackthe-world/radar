---
updated: 2026-07-31
owner: product
---

# Quality

Anti-slop checks, plus the handful of SEO rules that matter. Applies to every
surface Radar ships.

## Anti-slop

Fails review if any is true:

- [ ] Copy contains a term from `docs/INTENT/banned-words.txt` — CI catches this and fails the deploy
- [ ] A heading says nothing ("Powerful features", "Why choose us", "Get started today")
- [ ] Body copy restates the heading in different words
- [ ] A claim has no number behind it ("scans fast" — how fast? "many checks" — 18)
- [ ] Emoji used as a bullet, a status indicator, or decoration
- [ ] Three consecutive sentences with the same shape or length
- [ ] A testimonial, logo bar or stat that is not real
- [ ] An urgency cue the backend did not report (`GET /api/plus/status` returns the real seat count — use it)
- [ ] Generic stock illustration, gradient blob, or an AI-generated hero image
- [ ] A feature described as available when it is a reservation (Plus is early access; there is no billing)
- [ ] An upgrade prompt that does not name the specific thing being withheld

## Findings copy

The report is the product. Every finding must:

- Say what was **observed** before what is **wrong** with it
- Name the exact header, directive or flag in backticks
- State a real consequence, not "may pose a risk"
- Fit in two sentences
- Never claim more than was proven

`docs/INTENT/COPY.md` has the full voice rules.

## Accessibility

- Score and grade are never conveyed by colour alone — the grade letter and the status word carry it
- Every interactive element reachable and operable by keyboard
- Visible focus states; do not remove the outline without replacing it
- Contrast at least 4.5:1 for body text. A terminal aesthetic is not an excuse for grey-on-grey.
- The scanning state announces progress to screen readers, not just visually
- Form errors are associated with their input, not floating nearby

## Performance

- No layout shift once the report renders — reserve space for the score before it arrives
- The scanning state is visible within 100ms of submit
- Report pages render without waiting on analytics, fonts or images
- Mobile is not an afterthought: the domain input and scan button work one-handed on a small screen

## SEO

Ten rules, no more.

1. Title pattern: `<Page> — Radar` on the homepage; `<domain> security report — Radar` on `/scan/:id`
2. Meta description 140–160 characters, written per page, never templated from the H1
3. One `<h1>` per page, matching the page's actual job
4. OG image 1200×630. A report link pasted into Slack should show the domain, score and grade.
5. `og:title`, `og:description`, `og:image`, `twitter:card=summary_large_image` on every page
6. Canonical URL on every page
7. **Report pages must be `noindex`.** They contain a live list of a real site's weaknesses. Indexing them would publish a vulnerability database of other people's infrastructure — this is the most important rule here.
8. `sitemap.xml` covers marketing pages only, never `/scan/*`
9. `robots.txt` disallows `/scan/` and `/account`
10. `/.well-known/security.txt` must exist before launch. Radar reports its absence on other sites; not having one is indefensible.

## Dogfooding

Radar must score **A or better on its own scan** before launch, and the frontend
owns the headers that decide it: CSP, HSTS, `X-Content-Type-Options`,
`Referrer-Policy`, `Permissions-Policy`, frame-ancestors.

This is the cheapest possible credibility test, and the cheapest possible way to
lose credibility.

**Run it from outside the Worker.** `POST /api/scan` against
`radar.hackthe.world` does not work: a Worker fetching its own route loops back
and Cloudflare returns 522, so Radar grades an error page. Use an external
client — see `docs/ENGINEERING/GOTCHAS.md`.
