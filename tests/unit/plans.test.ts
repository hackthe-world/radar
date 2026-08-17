/**
 * Plan gating and report redaction.
 *
 * The free/Plus boundary is a revenue boundary. A bug that leaks remediation
 * guidance to free users costs money quietly; a bug that withholds it from Plus
 * users costs trust loudly. Both directions are tested.
 */

import { describe, expect, it } from 'vitest';

import { capabilitiesFor, PLANS } from '../../backend/src/plans.js';
import { MAX_EXPIRY_HOURS, MIN_EXPIRY_HOURS } from '../../backend/src/data/scans.js';
import { requireNullableInt } from '../../backend/src/lib/validate.js';
import { runChecks } from '../../backend/src/scanner/index.js';
import { redactForPlan } from '../../backend/src/scanner/redact.js';
import { scoreFindings, summarise } from '../../backend/src/scanner/scoring.js';
import type { ScanReport } from '../../backend/src/scanner/types.js';
import { buildContext } from './helpers.js';

function buildReport(): ScanReport {
  // A deliberately imperfect site, so there is remediation text to withhold.
  const findings = runChecks(buildContext({ headers: { Server: 'nginx/1.18.0' } }));
  return {
    id: 'testscan',
    engineVersion: 'test',
    target: { input: 'example.com', url: 'https://example.com/', host: 'example.com', finalUrl: 'https://example.com/' },
    scannedAt: '2026-01-01T00:00:00.000Z',
    durationMs: 10,
    outcome: 'graded',
    unscannableReason: null,
    score: scoreFindings(findings),
    summary: summarise(findings),
    findings,
    technology: { server: 'nginx/1.18.0', cdn: null, hosting: null, frameworks: [] },
    meta: { httpStatus: 200, redirectChain: [], notes: [] },
  };
}

describe('plan capabilities', () => {
  it('matches the published scan limits', () => {
    expect(capabilitiesFor('guest').scansPerDay).toBe(5);
    expect(capabilitiesFor('free').scansPerDay).toBe(10);
    expect(capabilitiesFor('plus').scansPerDay).toBe(25);
  });

  it('offers expiring links to paid plans only', () => {
    expect(capabilitiesFor('guest').temporaryLinks).toBe(false);
    expect(capabilitiesFor('free').temporaryLinks).toBe(false);
    expect(capabilitiesFor('plus').temporaryLinks).toBe(true);
    expect(capabilitiesFor('team').temporaryLinks).toBe(true);
  });

  it('matches the published saved-site limits', () => {
    expect(capabilitiesFor('guest').savedSites).toBe(0);
    expect(capabilitiesFor('free').savedSites).toBe(3);
    expect(capabilitiesFor('plus').savedSites).toBe(25);
  });

  it('gates remediation and detailed evidence behind Plus', () => {
    for (const plan of ['guest', 'free'] as const) {
      expect(capabilitiesFor(plan).remediationGuidance, plan).toBe(false);
      expect(capabilitiesFor(plan).detailedEvidence, plan).toBe(false);
    }
    for (const plan of ['plus', 'team'] as const) {
      expect(capabilitiesFor(plan).remediationGuidance, plan).toBe(true);
      expect(capabilitiesFor(plan).detailedEvidence, plan).toBe(true);
    }
  });

  it('defines every plan in the list', () => {
    for (const plan of PLANS) {
      expect(capabilitiesFor(plan), plan).toBeDefined();
    }
  });
});

describe('report expiry', () => {
  const field = 'expiresInHours';
  const bounds = { min: MIN_EXPIRY_HOURS, max: MAX_EXPIRY_HOURS };

  it('reads null as "make it permanent" rather than as a missing field', () => {
    // The whole undo path depends on this distinction. If `null` were treated
    // as absent, a paid user could set a countdown and never cancel it.
    expect(requireNullableInt({ [field]: null }, field, bounds)).toBeNull();
    expect(() => requireNullableInt({}, field, bounds)).toThrow();
  });

  it('accepts whole hours inside the published bounds', () => {
    expect(requireNullableInt({ [field]: MIN_EXPIRY_HOURS }, field, bounds)).toBe(1);
    expect(requireNullableInt({ [field]: 24 }, field, bounds)).toBe(24);
    expect(requireNullableInt({ [field]: MAX_EXPIRY_HOURS }, field, bounds)).toBe(8760);
  });

  it('refuses values that would produce a link already dead on arrival', () => {
    for (const bad of [0, -1, MAX_EXPIRY_HOURS + 1, 1.5, '24', true, NaN]) {
      expect(() => requireNullableInt({ [field]: bad }, field, bounds), String(bad)).toThrow();
    }
  });
});

describe('redaction', () => {
  const report = buildReport();

  it('strips remediation for guest and free', () => {
    for (const plan of ['guest', 'free'] as const) {
      const redacted = redactForPlan(report, plan);
      expect(redacted.findings.every((finding) => finding.remediation === null), plan).toBe(true);
      expect(redacted.limits.remediationGuidance).toBe(false);
    }
  });

  it('keeps remediation for Plus', () => {
    const redacted = redactForPlan(report, 'plus');
    expect(redacted.findings.some((finding) => finding.remediation !== null)).toBe(true);
    expect(redacted.limits.remediationGuidance).toBe(true);
  });

  it('never changes the score or the findings list', () => {
    // Redaction removes detail. If it ever changed a grade, a user would see a
    // different score before and after upgrading — the report must stay honest.
    for (const plan of PLANS) {
      const redacted = redactForPlan(report, plan);
      expect(redacted.score, plan).toEqual(report.score);
      expect(redacted.summary, plan).toEqual(report.summary);
      expect(redacted.findings.length, plan).toBe(report.findings.length);
      expect(
        redacted.findings.map((finding) => finding.id),
        plan,
      ).toEqual(report.findings.map((finding) => finding.id));
    }
  });

  it('truncates long evidence for limited plans and says so', () => {
    const longReport: ScanReport = {
      ...report,
      findings: [
        {
          ...report.findings[0]!,
          evidence: [
            { label: 'Header', value: 'x'.repeat(400) },
            { label: 'Second', value: 'y' },
            { label: 'Third', value: 'z' },
          ],
        },
      ],
    };

    const free = redactForPlan(longReport, 'free');
    const evidence = free.findings[0]!.evidence;
    expect(evidence.length).toBe(2);
    expect(evidence[0]!.truncated).toBe(true);
    expect(evidence[0]!.value.length).toBeLessThan(400);
    expect(free.limits.evidenceWithheld).toBe(1);

    const plus = redactForPlan(longReport, 'plus');
    expect(plus.findings[0]!.evidence.length).toBe(3);
    expect(plus.limits.evidenceWithheld).toBe(0);
  });
});
