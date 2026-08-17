/**
 * Scoring and grading.
 *
 * The base score is exactly 100 points across 12 checks; Permissions-Policy adds
 * up to 5 bonus points on top.
 *
 * **Radar always scores out of 100.** The bonus is not part of the denominator —
 * it sits above it, so a site that sets a Permissions-Policy lands somewhere
 * between 101 and 105 *out of 100*. That is the whole point of a bonus: it reads
 * as "this one went further" at a glance. Showing 105/105 made a perfect site
 * look merely complete, which is the opposite of what it earned.
 *
 * So there are two numbers and they are not interchangeable:
 *   SCORE_SCALE   (100) — the denominator every surface prints
 *   SCORE_CEILING (105) — the highest total actually reachable
 * `total` may legitimately exceed `SCORE_SCALE`. Nothing should clamp it to 100.
 *
 * The point budget below is the contract. `assertScoringIntegrity` fails the
 * test suite if the checks ever stop adding up to it.
 */

import type { Finding, Grade, ScanSummary, ScoreBreakdown } from './types.js';

export const BASE_MAX = 100;
export const BONUS_MAX = 5;

/** The denominator shown everywhere. Bonus points sit on top of this, not inside it. */
export const SCORE_SCALE = BASE_MAX;

/** The highest total a site can actually reach: every base point plus the bonus. */
export const SCORE_CEILING = BASE_MAX + BONUS_MAX;

/** The bonus check. Its points sit outside the 100-point base budget. */
export const BONUS_FINDING_ID = 'permissions_policy';

/** Declared point budget per scored check. Mirrors docs/INTENT/NORTH.md. */
export const BASE_POINT_BUDGET: Readonly<Record<string, number>> = {
  https_enabled: 5,
  http_to_https: 5,
  redirect_chain: 5,
  hsts: 10,
  csp_present: 20,
  csp_strength: 10,
  cookies: 15,
  clickjacking: 5,
  x_content_type_options: 5,
  referrer_policy: 5,
  mixed_content: 10,
  cors: 5,
};

const GRADE_THRESHOLDS: ReadonlyArray<{ grade: Grade; min: number }> = [
  { grade: 'S+', min: 101 },
  { grade: 'S', min: 93 },
  { grade: 'A', min: 85 },
  { grade: 'B', min: 75 },
  { grade: 'C', min: 65 },
  { grade: 'D', min: 50 },
  { grade: 'F', min: 0 },
];

export function gradeFor(total: number): Grade {
  for (const threshold of GRADE_THRESHOLDS) {
    if (total >= threshold.min) return threshold.grade;
  }
  return 'F';
}

export function scoreFindings(findings: Finding[]): ScoreBreakdown {
  let base = 0;
  let bonus = 0;

  for (const finding of findings) {
    if (finding.points.max === 0) continue; // informational
    if (finding.id === BONUS_FINDING_ID) bonus += finding.points.earned;
    else base += finding.points.earned;
  }

  base = Math.max(0, Math.min(BASE_MAX, Math.round(base)));
  bonus = Math.max(0, Math.min(BONUS_MAX, Math.round(bonus)));
  const total = base + bonus;

  return { base, baseMax: BASE_MAX, bonus, bonusMax: BONUS_MAX, total, max: SCORE_SCALE, grade: gradeFor(total) };
}

export function summarise(findings: Finding[]): ScanSummary {
  const summary: ScanSummary = { passed: 0, warnings: 0, failed: 0, informational: 0 };
  for (const finding of findings) {
    if (finding.status === 'pass' || finding.status === 'not_applicable') summary.passed += 1;
    else if (finding.status === 'warn') summary.warnings += 1;
    else if (finding.status === 'fail') summary.failed += 1;
    else summary.informational += 1;
  }
  return summary;
}

/**
 * Guard against the point budget drifting away from the documented table.
 * Called from the test suite, not at runtime — a scan should not spend cycles
 * re-proving arithmetic that CI already proved.
 */
export function assertScoringIntegrity(findings: Finding[]): void {
  const problems: string[] = [];
  const seen = new Set<string>();

  for (const finding of findings) {
    if (seen.has(finding.id)) problems.push(`duplicate finding id: ${finding.id}`);
    seen.add(finding.id);

    if (finding.points.earned > finding.points.max) {
      problems.push(`${finding.id} earned ${finding.points.earned} of a possible ${finding.points.max}`);
    }
    if (finding.points.earned < 0) problems.push(`${finding.id} earned a negative score`);

    if (finding.id === BONUS_FINDING_ID) {
      if (finding.points.max !== BONUS_MAX) problems.push(`${finding.id} max should be ${BONUS_MAX}`);
      continue;
    }
    const budgeted = BASE_POINT_BUDGET[finding.id];
    if (budgeted === undefined) {
      if (finding.points.max !== 0) problems.push(`${finding.id} scores points but is not in BASE_POINT_BUDGET`);
    } else if (finding.points.max !== budgeted) {
      problems.push(`${finding.id} max is ${finding.points.max}, budget says ${budgeted}`);
    }
  }

  for (const id of Object.keys(BASE_POINT_BUDGET)) {
    if (!seen.has(id)) problems.push(`missing scored finding: ${id}`);
  }

  const budgetTotal = Object.values(BASE_POINT_BUDGET).reduce((sum, points) => sum + points, 0);
  if (budgetTotal !== BASE_MAX) {
    problems.push(`BASE_POINT_BUDGET sums to ${budgetTotal}, expected ${BASE_MAX}`);
  }

  if (problems.length > 0) {
    throw new Error(`Scoring integrity violated:\n  - ${problems.join('\n  - ')}`);
  }
}
