---
updated: 2026-08-01
owner: backend
---

# Security

Radar is a security product that fetches arbitrary user-supplied URLs from
Cloudflare's network and publishes a list of a website's weaknesses. Both halves
of that sentence are a risk surface.

## Trust boundaries

| Boundary | Rule |
|---|---|
| Client → API | Nothing from a client is trusted. Every field passes `lib/validate.ts` before it reaches D1 or a fetch. |
| API → scan target | Every URL passes `scanner/target.ts`, **including every redirect hop**. |
| API → Clerk | Radar's own secret key over TLS. The response is trusted because Radar initiated the connection. |
| Stored report → viewer | Redacted per the viewer's plan on read, never on write. |

## SSRF — the one that would end the product

Radar's scan form is a public, unauthenticated endpoint that makes Radar fetch a
URL a stranger chose. If `scanner/target.ts` is wrong, Radar is a
request-forgery proxy.

**Blocked:** loopback (`127/8`, `::1`), private ranges (`10/8`, `172.16/12`,
`192.168/16`), link-local including `169.254.169.254` (cloud metadata),
carrier-grade NAT, multicast and reserved, IPv4-mapped IPv6, unique-local IPv6,
`localhost` and `*.localhost`, `.local`, `.internal`, `.lan`, `.corp`, `.test`,
`.onion`, known metadata hostnames, non-standard ports, credentials in the URL,
and any scheme other than http/https.

**Re-applied on every redirect hop.** A 302 to `169.254.169.254` is exactly the
attack a naive scanner enables.

**Known gap:** a public hostname can resolve to a private address after
validation. Workers' `fetch` does not expose the resolved IP, so this cannot be
closed here. Mitigated by Workers egress having no privileged network position —
there is no internal network for a rebind to reach. Recorded in `GOTCHAS.md`. If
Radar ever runs scans from anywhere with adjacency to internal services, this
becomes critical the same day.

Covered by `tests/unit/target.test.ts`. That file must never be deleted.

## Sessions

Clerk owns sessions entirely. Radar stores none and signs none.

- Every request re-verifies Clerk's `__session` JWT: RS256 signature, `exp`, `nbf`, `sub`, and `azp`.
- **No Clerk token is ever persisted.** Nothing in D1 grants access to anything.
- `azp` is checked against `PUBLIC_BASE_URL`'s origin. One Clerk instance can serve several apps; without this, a token minted for a different one would authenticate here.
- Verification is networkless when `CLERK_JWT_KEY` is set, so a signed-in request makes no outbound call.
- Emergency revocation is a Clerk dashboard action, not a Radar one.

A database dump contains no credentials of any kind — which is a direct
consequence of not owning sessions.

## CSRF

The API is same-origin and sends **no CORS headers**. A cross-origin site cannot
read a Radar response, so state-changing endpoints are protected by the same
policy that protects everything else. Adding an `Access-Control-Allow-Origin`
here would turn every user's browser into a scan proxy for someone else's site.

There is no sign-in flow on this API to protect — Clerk hosts it. That removed
the OAuth callback, the CSRF nonce cookie, and the open-redirect guard that a
`returnTo` parameter needs. `safeReturnPath` is kept for any future endpoint
that echoes a caller-supplied path.

## Abuse

| Control | Status |
|---|---|
| Daily scan quota per plan, atomic in D1 | Active |
| Turnstile on guest scans and reservations | Built, **off** (`REQUIRE_TURNSTILE="false"`) |
| GET and HEAD only — Radar never changes state on a target | Active |
| Directory probes limited to paths the page already references | Active |
| 10s timeout, 2 MiB body cap, ≤12 requests per scan | Active |
| Scanner identifies itself with a URL explaining what it is | Active |

Turnstile fails **closed**: when enforcement is on and the secret is missing,
scans are refused rather than allowed. An abuse control that fails open is worse
than none.

## What Radar deliberately does not do

Not caution — these are product boundaries from `docs/INTENT/NORTH.md`:

- No authentication or authorization testing
- No injection, XSS or SQLi probing
- No database or RLS detection
- No business-logic exploit testing
- No path brute-forcing or wordlist scanning
- No form submission on a target

## Data handling

| Data | Where | Notes |
|---|---|---|
| Scan reports | D1, full | Contains a live list of a site's weaknesses. Never sent to third-party analytics. |
| Email, name | D1, cached from Clerk | Refreshed at most daily |
| IP addresses | Raw, as the `scan_quota` subject key for guests | Day-scoped operational data. Never in a report, never in analytics. Rows are prunable by day and nothing joins them to an account. |
| Clerk tokens | Not stored, ever | |
| Session state | None. Clerk owns it. | |

Deleting a user cascades to scans and saved sites in one statement.

## Response headers

Every API response carries `X-Content-Type-Options: nosniff`,
`Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: DENY`,
`Cross-Origin-Resource-Policy: same-origin`, and `Cache-Control: no-store`.

The frontend must set its own CSP. Radar scoring its own site below an A would
be embarrassing, and it is the easiest possible dogfood test.

## Reporting a vulnerability in Radar

Publish `/.well-known/security.txt` before launch. Radar reports its absence on
other people's sites; not having one is indefensible.
