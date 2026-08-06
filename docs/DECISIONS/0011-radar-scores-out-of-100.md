# 0011 — Radar scores out of 100, and the bonus breaks it

**Date:** 2026-08-06
**Status:** accepted
**Supersedes:** the denominator paragraph in `SPEC/SURFACES.md`

## Context

Radar's point budget has always been 100 base points across 12 scored checks,
with 5 bonus points for a valid `Permissions-Policy` sitting **outside** that
budget. `scoring.ts` has said so since the engine was written.

Every surface then printed the denominator as `base + bonus` — 105. So the
scoring model said "100 with a bonus on top" while the product said "out of 105".

That gap is not cosmetic. It costs the bonus its entire meaning:

- A fully hardened site rendered **105/105**. Read at a glance, that is
  "complete" — the same thing every site clearing the base checks is. The number
  gave back nothing for the extra work.
- A site with a perfect base score and no `Permissions-Policy` rendered
  **100/105**, which reads as *incomplete* — a deduction for a bonus it never
  had. Exactly backwards.
- 105 is not a denominator anybody carries around. "I scored 94" is legible;
  "I scored 94 out of 105" makes the reader do arithmetic before they can tell
  whether it is good.

The score card made it worst, because a card is read without context. `105/105`
on a timeline is a full bar. `105/100` is somebody showing off, which is the
accurate reading and the one worth sharing.

## Decision

**The denominator is always 100. The total may exceed it.**

`scoring.ts` now exposes two separate numbers, and they are not interchangeable:

| Constant | Value | Meaning |
|---|---|---|
| `SCORE_SCALE` | 100 | the denominator every surface prints |
| `SCORE_CEILING` | 105 | the highest total actually reachable |

`ScoreBreakdown.max` carries `SCORE_SCALE`. `total` is *not* clamped to it — a
site that earns the bonus scores 101–105 out of 100, and breaking 100 is the
signal that somebody went past the baseline on purpose.

Grade bands are unchanged. S+ still starts at 101, which now reads exactly as it
behaves: **S+ is the grade for scoring over 100%.**

## Consequences

`report_json` stores the complete report, including the `score.max` that was
current when the row was written. Every scan already in D1 says `max: 105`, so
`findScan` overwrites `score.max` with `SCORE_SCALE` on read. Without that, an
old report renders `105/105` beside a new one at `105/100` and Radar looks like
it cannot count. Points, findings and grades in stored rows are untouched — only
the label of the scale changes, and the base budget was always 100 anyway.

No migration, and nothing to backfill: the fix is one assignment on the read
path, and it is correct for every row ever written regardless of engine version.

The `/api/catalogue` `scoring.max` field changes from 105 to 100. The `grades`
array still reports `S+ → max: 105`, because those are band edges rather than a
denominator — the top band genuinely does end at 105.

## Alternatives considered

**Keep 105 and explain it.** Explaining a number in a tooltip that has to travel
on a social card is not explaining it. The card is the surface that most needs
the number to be self-evident.

**Fold the bonus into the 100.** Make `Permissions-Policy` worth 5 of the base
100 and drop the bonus concept. Cleanest arithmetic, but it deletes the ability
to reward anything above the baseline, and `Permissions-Policy` is genuinely not
a baseline expectation the way HSTS or a CSP is. Scoring it as one would punish
sites for skipping something most of the web skips.

**Show `base/100 (+5 bonus)`.** Honest, and unreadable at card size. Two numbers
where one will do.
