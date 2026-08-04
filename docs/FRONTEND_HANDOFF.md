---
updated: 2026-08-02
owner: backend
audience: the frontend agent
---

# Frontend handoff

The backend is done and deployed. This is everything you need to build the
frontend without reading the Worker source.

**Read in this order:** this file → `docs/SPEC/API.md` → `docs/INTENT/NORTH.md`
→ `docs/SPEC/SURFACES.md`. Then start building.

---

## 1. What already exists

One Cloudflare Worker serves both the API and the frontend. There is no Pages
project, no second Worker, no separate API domain. If you think there is, your
context is stale — read `docs/ENGINEERING/ARCHITECTURE.md`.

```
radar.hackthe.world
  /api/*   → Worker (backend/src) — done
  /*       → static files from frontend/ — yours
```

Working today:

- The full scan engine: 18 checks, 100-point base score, 5-point Permissions-Policy bonus, S+ → F grades
- Scan storage, shareable report links, plan-based link expiry
- Daily scan quota per plan, enforced atomically
- Clerk sign-in verified per request; Radar holds no session of its own
- Saved websites with per-plan caps
- Plus early-access reservations
- Plan-based redaction (evidence detail and remediation are Plus-only)
- Turnstile widgets on both scan forms, the Plus reservation form, and the
  sign-in gate. Verification is server-side; enforcement is behind
  `REQUIRE_TURNSTILE`, currently off pending `TURNSTILE_SITE_KEY`. Read both
  from `GET /api/catalogue` — never hardcode either. See `DECISIONS/0008`.
- Radar's own security headers, set by the Worker on every response
  (`backend/src/lib/security-headers.ts`). **If you add a third-party script,
  font or image host, add it to the CSP there or it will be blocked in
  production and work fine in local dev.**

Not built, on purpose: billing, multi-page crawling, TLS certificate details,
secret scanning, scheduled scans, alerts, PDF export. Those are Plus features
and the product plan says to validate demand through reservations first. Do not
build UI that promises them as available — market them as early access.

## 2. Frontend implementation

The source lives in `web/` and uses Astro as a build-only development tool.
`npm run build` generates static HTML, CSS, and JavaScript in `frontend/`; Astro
does not run in the Worker and adds no frontend runtime dependency.

The Worker serves `frontend/` through the existing `ASSETS` binding with
`not_found_handling: "single-page-application"`, so client-side routing works —
any unmatched path gets `index.html`. There is still one Worker, one deploy,
and no Pages project. Do not change `main`, the `[assets]` block, or the routes
in `wrangler.toml` without saying so in `docs/DECISIONS/`.

## 3. Surfaces to build

Full detail in `docs/SPEC/SURFACES.md`. In priority order:

1. **Homepage** (`/`) — hero with the domain input, checks overview, example report, how it works, why Radar, free vs Plus, FAQ, closing CTA
2. **Report page** (`/scan/:id`) — score, grade, summary counts, category filters, findings, evidence, technology, metadata, expiry notice
3. **Account** (`/account`) — plan, scans remaining, recent scans, saved websites, upgrade, sign out. Nothing more. Do not build an analytics dashboard before anyone is using this.
4. **Plus early access** (`/plus`) — reservation form, seats remaining

## 4. The five things that will bite you

**Scans take 2–12 seconds.** `POST /api/scan` is synchronous. Build a real
progress state — a spinner with no feedback reads as a hang at 8 seconds.

**Never recompute the score.** Render `report.score.total` and
`report.score.grade`. Summing `points.earned` yourself will eventually disagree
with the server, and the server is right.

**Copy comes from the API.** `finding.description` and `finding.remediation` are
written for a non-specialist and are the actual product. Render them verbatim.
Do not paraphrase, shorten, or wrap them in your own explanation.

**An unreachable site is a successful scan.** It returns `201` with a report
whose `https_enabled` finding failed. Only `scan_failed` (502) means Radar
broke.

**Drive the UI from `capabilities`, not the plan name.** `GET /api/me` returns
`capabilities`; branch on `capabilities.remediationGuidance`, not
`plan === 'plus'`. When limits change, your code needs no edit.

## 5. Auth is Clerk, and the backend has no auth endpoints

Mount Clerk's components. That is the whole sign-in UI — Clerk owns the form,
the password, social providers and MFA, and it owns the session.

Clerk sets a `__session` cookie on this origin, so every same-origin API call is
already authenticated. **There is nothing to call on the backend to sign in,
sign out, or refresh.**

Fetch `GET /api/catalogue` and use `clerk.publishableKey` (`pk_…`) to initialise
Clerk. It is `null` until the Worker var is configured; keep sign-in disabled
and explain that account access is not configured in that state.

```jsx
<SignedOut><SignInButton /></SignedOut>
<SignedIn><UserButton /></SignedIn>
```

Sign-out is Clerk's `signOut()`. Do not call the API.

If you ever need an explicit token — a call where the cookie will not ride
along — `Authorization: Bearer ${await getToken()}` works too.

**Claiming a guest scan.** Someone scans as a guest, then signs in. Right after
Clerk reports a signed-in user, hand the backend the scan ids that browser ran
while signed out:

```js
await fetch('/api/scans/claim', {
  method: 'POST',
  credentials: 'same-origin',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ scanIds: [scanId] }),
});
```

`claimed` may be lower than `requested` — already-owned scans are skipped. That
is not an error.

## 6. Every fetch needs credentials

```js
fetch('/api/me', { credentials: 'same-origin' })
```

The session is a cookie. Omit this and every authenticated call silently behaves
as a guest — which looks like a backend bug and is not one.

## 7. Error handling

Every error body is `{ error: { code, message }, requestId }`. `message` is
written for the user; render it. Branch on `code`, never on `message` text.

```js
async function api(path, init) {
  const res = await fetch(path, { credentials: 'same-origin', ...init });
  const body = await res.json();
  if (!res.ok) throw Object.assign(new Error(body.error.message), { code: body.error.code, ...body.error });
  return body;
}
```

The four you must handle by name:

| Code | UI |
|---|---|
| `invalid_target` | Inline under the domain input. `message` is already specific. |
| `quota_exceeded` | Show `limit` and `resetsAt`. For guests, this is the sign-up moment. |
| `report_expired` | "This link expired" + a re-scan button. Not a 404 page. |
| `unauthorized` | Open Clerk's sign-in. The backend has no auth route to redirect to. |

## 8. Numbers come from `/api/catalogue`

Check names, point values, grade bands and the full plan table are served from
the same constants the scanner uses. Build the checks overview and the pricing
table from that response. Hardcoding a second copy is how a pricing page starts
lying.

## 9. Design

`docs/INTENT/COPY.md` has the voice rules and approved terms.
`docs/INTENT/banned-words.txt` is enforced by CI — `npm run validate` greps your
built output and **fails the deploy** on a hit. It bans hype ("cutting-edge",
"seamless") and, more importantly, overclaiming ("bulletproof", "100% secure",
"pentested"). Radar reports publicly visible configuration; it certifies
nothing. That is a legal boundary, not a style preference.

Identity is terminal-inspired, per the product brief. There is no design system
in the repo yet — establish one in `design_system/` and write down the rules.

## 10. CMS content

Homepage marketing copy is stored in `content/home.json`. Astro embeds that
file at build time, and the rendered homepage exposes matching `data-cms`
targets for IND's Space CMS. The CMS site id and clean editor route are
`hacktheworld-radar` and `/hacktheworld-radar`.

## 11. Before you open a PR

```bash
npm run typecheck
npm test
npm run validate     # contracts + surface drift + banned words. This gates the deploy.
```

Then follow the branch model in `AGENTS.md`: work on `claude/<task>`, PR into
`beta`, never push to `master`. Master deploys to production and only the human
owner merges into it.

## 12. Local development

```bash
npm install
npm run build
npx wrangler d1 migrations apply radar-db --local
npm run dev
```

`wrangler dev` serves `frontend/` and the API together on one origin, exactly
like production. Copy `.dev.vars.example` to `.dev.vars` and fill it in — see
`docs/ENGINEERING/ENV.md`.

Sign-in locally needs a Clerk **development** instance; `http://localhost:8787`
must be set as `PUBLIC_BASE_URL` and is then the only accepted authorized party.
Everything else — scanning, reports, quota, catalogue — works offline against
local D1.

**Testing without burning quota.** Guests get 5 scans a day, which is about five
minutes of development. Send `X-Radar-Quota-Bypass: <QUOTA_BYPASS_TOKEN>` to
skip the limit. Temporary scaffolding — see
`docs/DECISIONS/0007-temporary-quota-bypass.md`.
