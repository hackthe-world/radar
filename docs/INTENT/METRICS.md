---
updated: 2026-08-04
owner: product
---

# Metrics

## North star

**Scans that produce a shared or saved report.**

Not raw scan count. A scan someone shares with a developer or saves to their
account is a scan that did its job; a bounce after seeing a score is a scan that
did not. This number is what proves Radar is useful before anyone has paid for
anything.

## Business metrics

| Metric | Why it matters |
|---|---|
| Guest scans per day | Top of funnel |
| Guest → free account conversion | Does the report earn a sign-up? |
| Free → Plus reservation conversion | Is there real demand for paid depth? |
| Scans per active account per week | Habit, or one-off curiosity? |
| Report link views by someone other than the scanner | The sharing loop working |
| Median score of scanned sites | Product truth: is the scoring calibrated, or is everything an F? |

## Health metrics

| Metric | Watch for |
|---|---|
| p50 / p95 scan duration | p95 above ~15s means the timeout budget needs work |
| Scan failure rate (`scan_failed`, 502) | Radar's own errors. Should be near zero. |
| Unreachable-target rate | A jump means a validator regression, not a wave of dead sites |
| `quota_exceeded` rate | High for guests is a conversion signal; high for Plus is a pricing signal |
| Distinct targets per source IP | Abuse detection — the trigger for turning Turnstile on |

## Baselines

None yet. **Record the first week's numbers here** — a baseline written down
after the fact is a number someone chose, not one that happened.

Nothing can accumulate while Cloudflare Access sits in front of the site: a
visitor who never reaches Radar is a visitor who is never counted, and the
dashboard will read zero for reasons that have nothing to do with the product.
**The first honest week starts the day Access comes off.**

## Canonical event names

Custom events only. No autocapture: it produces volume, not answers, and it
would record scan targets as page URLs.

Who emits an event decides whether it can be trusted, so the table says.
Browser-reported events are behavioural and nobody gains by forging one.
Worker-emitted events state a business outcome and are written from inside the
handler that performed it — `POST /api/events` refuses them.

| Event | Emitted by | Properties |
|---|---|---|
| `page_view` | browser | `surface` |
| `scan_started` | browser | `authenticated` |
| `scan_completed` | Worker | `grade`, `score`, `duration_ms`, `plan`, `reachable` |
| `scan_blocked` | Worker | `reason` (the API error code — `quota_exceeded`, `invalid_target`, `turnstile_failed`, `scan_failed`), `plan` |
| `report_viewed` | Worker | `is_owner`, `plan`, `age_hours` |
| `report_shared` | browser | `method` (`copy_link` / `native_share` / `download_card` / `x` / `reddit`) |
| `report_expired_hit` | Worker | `plan` |
| `upgrade_prompt_shown` | browser | `surface`, `reason` |
| `upgrade_prompt_clicked` | browser | `surface`, `reason` |
| `signin_started` | browser | `screen_hint`, `from_surface` |
| `signin_completed` | Worker | `new_account` |
| `site_saved` | Worker | `plan` |
| `plus_reserved` | Worker | `customer_type`, `position` |

`most_wanted_feature` is the highest-value field there is — the direct answer to
"what should we build first", from people who raised their hand. It is
deliberately **not** an event property. It is free text a person typed, it is
already in `plus_reservations`, and `GET /api/stats` reads it from there
verbatim. Copying unbounded user-authored text into the analytics table would
gain nothing and is exactly the field somebody eventually pastes an email into.

`backend/src/lib/analytics.ts` is the executable copy of this table. A name or
property that is not in it is dropped at the boundary, so the two cannot drift
into a metric that is quietly half its real size.

## Never record

- **The scanned domain.** It is in the `scans` table where it belongs, tied to a scan the user asked for. In the `events` table it is a list of other people's infrastructure. `tests/unit/analytics.test.ts` fails if a property that could carry one is ever added.
- **Email addresses.** User id only.
- **Findings or evidence.** The report contains a live list of a site's weaknesses. It does not leave Radar.
- **Session tokens or Clerk ids.**
- **IP addresses.** Used to derive the daily visitor hash and then discarded. Never stored.
- **Page paths.** `page_view` carries a route name (`home`, `scan`, `plus`, `stats`), never a URL — `/scan/<id>` resolves to a scanned domain, and storing the path would smuggle one in.

## Reading `report_shared`

The north star counts *shared or saved*, and the five `method` values are five
different intentions. Read them apart, not as one total:

| `method` | The intention behind it |
|---|---|
| `copy_link` | Send it to whoever owns the site. The original loop. |
| `native_share` | The same thing, from a phone, into a messaging app. |
| `download_card` | Keep the image. Often the precursor to a post Radar never sees. |
| `x` | Tell a timeline. |
| `reddit` | Tell a forum. |

`x` and `reddit` are the only two that reliably bring a stranger back, so they
are the ones worth watching against `report_viewed` where `is_owner` is false.
`download_card` will always undercount its own effect — an image posted from
someone's camera roll carries no referrer.

## Instrumentation status

**Live since 2026-08-03.** Every event in the table above is recorded.

First-party, in the same D1 database as everything else. No PostHog, no Sentry,
no third-party script. Three reasons, in `DECISIONS/0009`: a tracker on the
homepage would fail Radar's own scan and put a foreign origin in the CSP; no
cookie means no consent banner between a visitor and the scan button; and the
interesting joins are against `scans` and `plus_reservations`, which are already
here.

Read it at **`/admin`**, or `GET /api/stats?days=30`. Access is by Clerk user id
in `ADMIN_CLERK_USER_IDS`; empty means nobody.

**Visitors are counted per UTC day and summed.** The identifier is
HMAC(daily salt, IP + user agent), and the salt is regenerated every night and
kept only in D1 — so a returning visitor counts once per day and no query can
link them across days. That is the price of not setting a cookie, it is stated
in `window.note` on every response, and it is the one number here that means
something slightly different from what its name suggests.

Health metrics remain in Workers observability as structured JSON logs; those
answer "is Radar working", which is a different question from this file's.
