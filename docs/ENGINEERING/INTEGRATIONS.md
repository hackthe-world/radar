---
updated: 2026-07-31
owner: backend
---

# Integrations

Every external service Radar talks to, what leaves the Worker, and what happens
when it is down.

## WorkOS AuthKit — identity

**Purpose.** Sign-in, sign-up and session revocation. WorkOS owns the credential
surface; Radar never renders a login form or handles a password.

**Endpoints used** (`backend/src/lib/workos.ts`):

| Call | When |
|---|---|
| `GET /user_management/authorize` | Redirect target for `/api/auth/start` |
| `POST /user_management/authenticate` | Exchange the code on callback |
| `POST /user_management/sessions/revoke` | Sign-out |
| `GET /user_management/sessions/logout` | Returned to the browser to finish global sign-out |

**Data sent.** The authorization code, Radar's client id and API key, and
optionally the user's IP and user agent (WorkOS uses them for its own risk
signals).

**Data stored.** WorkOS user id, email, name, and the session id from the access
token's `sid` claim. **Access and refresh tokens are never stored and never
reach the browser.** See `docs/DECISIONS/0003-workos-for-identity.md`.

**Failure behaviour.** `/api/auth/start` and `/api/auth/callback` fail; the
callback redirects to `/?authError=signin_failed` rather than showing a JSON
body to a browser navigation. Existing sessions keep working — they are Radar
rows and need no WorkOS call to validate. **Scanning is completely unaffected**,
which is the point of guests not needing an account.

**Not integrated.** SSO connections, directory sync, organizations, MFA policy.
AuthKit handles MFA itself if enabled in the dashboard; Radar does not model it.

## Cloudflare Turnstile — abuse prevention

**Purpose.** Keep anonymous scanning from becoming a free scanning API for
someone else's automation.

**Endpoint.** `POST https://challenges.cloudflare.com/turnstile/v0/siteverify`

**Data sent.** The widget token, Radar's secret key, and the client IP.

**Applies to.** Guest scans and Plus reservations. Signed-in users are already
rate-limited by account.

**Currently off.** `REQUIRE_TURNSTILE="false"` so the frontend can ship before
the widget is wired up. Only the daily quota limits abuse until it is on.

**Failure behaviour.** When enforcement is on, a verification failure or a
missing secret **refuses the scan**. It fails closed, deliberately: an abuse
control that fails open is worse than none.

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

- **Email.** Nothing sends mail. WorkOS handles verification and password resets. There is no transactional email in Radar.
- **PostHog / Sentry.** Named in the stack but not wired up. Logs are structured JSON in Workers observability, which is enough to launch. `docs/INTENT/METRICS.md` lists the events to emit when analytics arrives.
- **Payments.** Plus is a reservation list; there is no billing.
