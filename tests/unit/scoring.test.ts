/**
 * The scoring contract.
 *
 * These tests exist because the point table is a published product promise:
 * the Notion spec, the pricing page and the report all claim "out of 100, plus
 * a 5-point bonus". If a check's budget drifts, this file fails before a user
 * ever sees a wrong grade.
 */

import { describe, expect, it } from 'vitest';

import { runChecks } from '../../backend/src/scanner/index.js';
import {
  assertScoringIntegrity,
  BASE_MAX,
  BASE_POINT_BUDGET,
  BONUS_MAX,
  gradeFor,
  scoreFindings,
  SCORE_CEILING,
  SCORE_SCALE,
  summarise,
} from '../../backend/src/scanner/scoring.js';
import { buildContext, findingById, PERFECT_HEADERS } from './helpers.js';

describe('point budget', () => {
  it('sums to exactly 100 across the base checks', () => {
    const total = Object.values(BASE_POINT_BUDGET).reduce((sum, points) => sum + points, 0);
    expect(total).toBe(BASE_MAX);
    expect(BASE_MAX + BONUS_MAX).toBe(SCORE_CEILING);
  });

  it('matches the published table check by check', () => {
    expect(BASE_POINT_BUDGET).toEqual({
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
    });
  });

  it('holds for a perfect site, a bare site and an unreachable one', () => {
    const scenarios = [
      buildContext({ headers: PERFECT_HEADERS }),
      buildContext({ headers: {} }),
      buildContext({ reachable: false, failureReason: 'the hostname could not be resolved' }),
    ];
    for (const context of scenarios) {
      expect(() => assertScoringIntegrity(runChecks(context))).not.toThrow();
    }
  });
});

describe('grades', () => {
  it('maps each published band to its grade', () => {
    expect(gradeFor(105)).toBe('S+');
    expect(gradeFor(101)).toBe('S+');
    expect(gradeFor(100)).toBe('S');
    expect(gradeFor(93)).toBe('S');
    expect(gradeFor(92)).toBe('A');
    expect(gradeFor(85)).toBe('A');
    expect(gradeFor(84)).toBe('B');
    expect(gradeFor(75)).toBe('B');
    expect(gradeFor(74)).toBe('C');
    expect(gradeFor(65)).toBe('C');
    expect(gradeFor(64)).toBe('D');
    expect(gradeFor(50)).toBe('D');
    expect(gradeFor(49)).toBe('F');
    expect(gradeFor(0)).toBe('F');
  });
});

describe('a fully hardened site', () => {
  const findings = runChecks(buildContext({ headers: PERFECT_HEADERS }));
  const score = scoreFindings(findings);

  it('scores 100 on the base and takes the bonus', () => {
    expect(score.base).toBe(100);
    expect(score.bonus).toBe(5);
    expect(score.total).toBe(105);
  });

  // The bonus is only legible as a bonus if the denominator stays put. A site
  // that earns it posts 105/100, not 105/105 — the second reads as "complete",
  // which is what every site clearing the base checks already is.
  it('reports the total above a denominator that stays at 100', () => {
    expect(score.max).toBe(SCORE_SCALE);
    expect(SCORE_SCALE).toBe(100);
    expect(score.total).toBeGreaterThan(score.max);
  });

  it('is the only way to reach S+', () => {
    expect(score.grade).toBe('S+');
  });

  it('reports no failures', () => {
    const summary = summarise(findings);
    expect(summary.failed).toBe(0);
    expect(summary.warnings).toBe(0);
  });
});

describe('a site with no security headers at all', () => {
  const findings = runChecks(buildContext({ headers: {} }));
  const score = scoreFindings(findings);

  it('still earns the transport points it genuinely deserves', () => {
    // HTTPS works and redirects correctly — those are real passes and the score
    // must not punish a site for the checks it did pass.
    expect(findingById(findings, 'https_enabled').points.earned).toBe(5);
    expect(findingById(findings, 'http_to_https').points.earned).toBe(5);
  });

  it('takes no bonus', () => {
    expect(score.bonus).toBe(0);
  });

  it('lands in a failing band', () => {
    expect(score.total).toBeLessThan(50);
    expect(score.grade).toBe('F');
  });
});

describe('an unreachable site', () => {
  const findings = runChecks(buildContext({ reachable: false }));
  const score = scoreFindings(findings);

  it('grades F rather than crashing', () => {
    expect(score.grade).toBe('F');
    expect(score.bonus).toBe(0);
  });

  it('awards no points for checks it could not actually perform', () => {
    // Regression guard: "no cookies were set" and "the redirect chain is short"
    // are both trivially true of a domain that never responded. Awarding them
    // handed 20 points to a site that does not exist.
    for (const id of ['cookies', 'redirect_chain', 'cors', 'hsts', 'csp_present', 'mixed_content']) {
      expect(findingById(findings, id).points.earned, id).toBe(0);
    }
  });

  it('never returns a negative or over-ceiling score', () => {
    expect(score.base).toBeGreaterThanOrEqual(0);
    expect(score.total).toBeLessThanOrEqual(SCORE_CEILING);
  });
});
