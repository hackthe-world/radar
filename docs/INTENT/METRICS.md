---
updated: 2026-07-31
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

None yet. Nothing has launched. **Record the first week's numbers here** — a
baseline written down after the fact is a number someone chose, not one that
happened.

## Canonical event names

Custom events only. No autocapture: it produces volume, not answers, and it
would record scan targets as page URLs.

| Event | Properties |
|---|---|
| `scan_started` | `authenticated`, `plan` |
| `scan_completed` | `grade`, `score`, `duration_ms`, `plan`, `reachable` |
| `scan_blocked` | `reason` (`quota_exceeded` / `invalid_target` / `turnstile_failed`), `plan` |
| `report_viewed` | `is_owner`, `plan`, `age_hours` |
| `report_shared` | `method` (`copy_link` / `native_share`) |
| `report_expired_hit` | `plan` |
| `upgrade_prompt_shown` | `surface`, `reason` |
| `upgrade_prompt_clicked` | `surface`, `reason` |
| `signin_started` | `screen_hint`, `from_surface` |
| `signin_completed` | `new_account` |
| `site_saved` | `plan` |
| `plus_reserved` | `customer_type`, `most_wanted_feature`, `position` |

`most_wanted_feature` on `plus_reserved` is the highest-value field in this
table. It is the direct answer to "what should we build first", collected from
people who raised their hand.

## Never record

- **The scanned domain, in analytics.** It is in D1 where it belongs, tied to a scan the user asked for. In a third-party analytics tool it is someone's infrastructure list.
- **Email addresses.** User id only.
- **Findings or evidence.** The report contains a live list of a site's weaknesses. It does not leave Radar.
- **Session tokens or WorkOS ids.**

## Instrumentation status

Not wired up. PostHog and Sentry are in the stack but not integrated — see
`docs/ENGINEERING/INTEGRATIONS.md`.

Today the backend emits structured JSON logs (`scan_completed`,
`signin_completed`, `plus_reservation`) to Workers observability, which covers
the health metrics. The business metrics need a frontend analytics integration;
the table above is the contract for it, so client and server agree on names from
the first event.
