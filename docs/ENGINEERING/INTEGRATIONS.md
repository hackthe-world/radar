---
updated: 2026-08-03
owner: backend
---

# Integrations

Every external service Radar talks to, what leaves the Worker, and what happens
when it is down.

## Clerk — identity and sessions

**Purpose.** Everything about who a user is and whether they are signed in.
Clerk owns the credential surface *and* the session; Radar never renders an auth
form, handles a password, or issues a cookie.

**Endpoints used** (`backend/src/lib/clerk.ts`):

| Call | When |
|---|---|
| `GET /v1/jwks` | Once per isolate, only when `CLERK_JWT_KEY` is unset |
| `GET /v1/users/{id}` | Once when a Radar account row is created, then at most daily |

There is no call on the hot path. With `CLERK_JWT_KEY` set, verifying a signed-in
request is pure computation — signature check plus one indexed D1 read.

**Data sent.** Radar's secret key, and a Clerk user id on profile lookups.
Nothing about the scan, the target, or the report ever reaches Clerk.

**Data stored.** Clerk user id, and a cached copy of email and name.
**No Clerk token is ever stored.**

**Failure behaviour.** A request carrying a token fails with a 500 only when
both verification sources are unavailable: no `CLERK_JWT_KEY` and no
`CLERK_SECRET_KEY`, or Clerk is unreachable during the JWKS fallback. With a
JWT key but no secret, verification stays networkless and profile fields remain
null until the secret is configured. **Guest scanning is completely unaffected**
— that path never touches Clerk, which is the point of not requiring an account.

**Why not `@clerk/backend`.** It targets Node-ish runtimes and carries far more
surface than the two operations above. The PEM-to-JWK transform in `clerk.ts` is
byte-for-byte what Clerk's own SDK does.

**Not integrated.** Organizations, roles, directory sync, webhooks. Clerk handles
MFA and social providers itself via dashboard configuration; Radar does not model
them. A Clerk organization membership must never grant a Radar plan.

**Production social provider.** Google OAuth is configured through the dedicated
Google Cloud project `hacktheworld-radar`, with Clerk's callback as the only
redirect URI. The app is published for external users. Unconfigured GitHub and
GitLab providers are disabled so the sign-in surface never offers a broken path.

## Cloudflare Turnstile — abuse prevention

**Purpose.** Keep anonymous scanning from becoming a free scanning API for
someone else's automation.

**Endpoint.** `POST https://challenges.cloudflare.com/turnstile/v0/siteverify`

**Data sent.** The widget token, Radar's secret key, and the client IP.

**Applies to.** Guest scans and Plus reservations. Signed-in users are already
rate-limited by account.

**Currently on.** `REQUIRE_TURNSTILE="true"`; the frontend renders a managed
widget for scans, Plus reservations and the sign-in gate.

**Failure behaviour.** When enforcement is on, a verification failure or a
missing secret **refuses the scan**. It fails closed, deliberately: an abuse
control that fails open is worse than none.

## Cloudflare Email Sending — Plus notifications

**Purpose.** Notify the operator when a new Plus early-access reservation is
stored. Re-submitting an existing email updates the row without sending a
duplicate notification.

**Binding.** Native `EMAIL` Worker binding. The route hardcodes
`team@radar.hackthe.world` as the recipient; no request field can change it.
Mail is sent from `radar@hackthe.world`; the `hackthe.world` sending domain is
onboarded in Cloudflare Email Service. No API key or third-party runtime
dependency exists.

**Data sent.** The five answers already stored in `plus_reservations`, plus the
queue position. User values are escaped before the HTML body is composed.

**Failure behaviour.** The reservation remains successful and visible in
`/admin`; the Worker logs the mail failure. A notification outage must not make
the form lie that the already-stored reservation failed.

## The scan targets themselves

Radar's main outbound traffic is to sites users ask it to scan. This is the
integration with the most risk, so it has the most constraints.

**Per scan:** at most 12 requests — 1 plain-HTTP probe, up to 6 HTTPS hops,
1 CORS probe, up to 2 `security.txt` attempts, up to 3 directory probes.

**Per request:** 10-second timeout, 2 MiB body cap, `redirect: 'manual'`,
`cacheTtl: 0` so a cached answer never reports someone else's headers.

**Identifies itself.** `RadarScanner/1.0` with a URL explaining the scanner, so
an operator seeing it in their logs can find out what it is.

**Only GET and HEAD.** Radar never sends a request that could change state on a
target. Directory probes are limited to paths the scanned page already
references — Radar does not brute-force a wordlist against someone's server.

**SSRF containment.** `scanner/target.ts` is the boundary, re-applied to every
redirect hop. Read it before changing anything in `scanner/`.

## Not integrated

- **PostHog / Sentry.** Not wired up. Product analytics are first-party in D1;
  operational logs remain structured JSON in Workers observability.
- **Payments.** Plus is a reservation list; there is no billing.
