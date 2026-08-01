/**
 * Plan-based report redaction.
 *
 * The scan engine always produces the complete report; this is the single place
 * where it is cut down for the plan that asked for it. Redaction happens on the
 * way out of the Worker, never on the way into D1 — otherwise a user who
 * upgrades would be stuck with the thin version of scans they already ran.
 */

import { capabilitiesFor, type Plan } from '../plans.js';
import type { Evidence, Finding, ScanReport } from './types.js';

/** Enough to see what was found, short enough that the value is not the answer. */
const TRUNCATED_EVIDENCE_LENGTH = 120;
const MAX_EVIDENCE_ITEMS_LIMITED = 2;

function truncateEvidence(evidence: Evidence[]): Evidence[] {
  return evidence.slice(0, MAX_EVIDENCE_ITEMS_LIMITED).map((item) => {
    if (item.value.length <= TRUNCATED_EVIDENCE_LENGTH) return { ...item, truncated: false };
    return {
      label: item.label,
      value: `${item.value.slice(0, TRUNCATED_EVIDENCE_LENGTH)}…`,
      truncated: true,
    };
  });
}

export interface RedactedReport extends ScanReport {
  /** What the requesting plan did not receive. Drives the upgrade prompt. */
  limits: {
    plan: Plan;
    detailedEvidence: boolean;
    remediationGuidance: boolean;
    /** Number of evidence items withheld across all findings. */
    evidenceWithheld: number;
  };
}

export function redactForPlan(report: ScanReport, plan: Plan): RedactedReport {
  const capabilities = capabilitiesFor(plan);

  if (capabilities.detailedEvidence && capabilities.remediationGuidance) {
    return {
      ...report,
      limits: { plan, detailedEvidence: true, remediationGuidance: true, evidenceWithheld: 0 },
    };
  }

  let evidenceWithheld = 0;
  const findings: Finding[] = report.findings.map((finding) => {
    const evidence = capabilities.detailedEvidence ? finding.evidence : truncateEvidence(finding.evidence);
    evidenceWithheld += Math.max(0, finding.evidence.length - evidence.length);
    return {
      ...finding,
      evidence,
      remediation: capabilities.remediationGuidance ? finding.remediation : null,
    };
  });

  return {
    ...report,
    findings,
    limits: {
      plan,
      detailedEvidence: capabilities.detailedEvidence,
      remediationGuidance: capabilities.remediationGuidance,
      evidenceWithheld,
    },
  };
}
