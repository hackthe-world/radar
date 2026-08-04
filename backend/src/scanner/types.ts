/**
 * The scan report contract.
 *
 * This shape is what the frontend renders and what `GET /api/scan/:id` returns.
 * Changing a field name here is a breaking API change — see docs/SPEC/API.md.
 */

export const FINDING_CATEGORIES = [
  'transport',
  'headers',
  'csp',
  'cookies',
  'content',
  'cors',
  'disclosure',
  'technology',
] as const;
export type FindingCategory = (typeof FINDING_CATEGORIES)[number];

/**
 * `pass`  — the control is correctly configured.
 * `warn`  — configured, but weaker than it should be.
 * `fail`  — missing or actively dangerous.
 * `info`  — reported for context, never scored.
 * `not_applicable` — nothing to check; scored as full marks where points exist.
 */
export type FindingStatus = 'pass' | 'warn' | 'fail' | 'info' | 'not_applicable';

export type Severity = 'critical' | 'high' | 'medium' | 'low' | 'info';

export interface Evidence {
  /** Short label, e.g. "Content-Security-Policy" or "Set-Cookie: session". */
  label: string;
  /** Raw observed value. Truncated for plans without detailed evidence. */
  value: string;
  /** True when `value` was shortened for the requesting plan. */
  truncated?: boolean;
}

export interface Finding {
  /** Stable machine id, e.g. "hsts". Safe to use as a React key or filter value. */
  id: string;
  category: FindingCategory;
  title: string;
  status: FindingStatus;
  severity: Severity;
  /** Points contributed to the score. `max: 0` marks an informational finding. */
  points: { earned: number; max: number };
  /** One or two sentences explaining what was observed and why it matters. */
  description: string;
  evidence: Evidence[];
  /** Plus and above only. `null` for guest and free. */
  remediation: string | null;
}

export type Grade = 'S+' | 'S' | 'A' | 'B' | 'C' | 'D' | 'F';

export interface ScoreBreakdown {
  /** Sum of base checks, out of `baseMax`. */
  base: number;
  baseMax: number;
  /** Bonus points (Permissions-Policy), out of `bonusMax`. */
  bonus: number;
  bonusMax: number;
  total: number;
  max: number;
  grade: Grade;
}

export interface RedirectHop {
  url: string;
  status: number;
  location: string | null;
}

export interface TechnologyProfile {
  server: string | null;
  cdn: string | null;
  hosting: string | null;
  frameworks: string[];
}

export interface ScanSummary {
  passed: number;
  warnings: number;
  failed: number;
  informational: number;
}

export interface ScanReport {
  id: string;
  engineVersion: string;
  target: {
    input: string;
    url: string;
    host: string;
    finalUrl: string | null;
  };
  scannedAt: string;
  durationMs: number;
  score: ScoreBreakdown;
  summary: ScanSummary;
  findings: Finding[];
  technology: TechnologyProfile;
  meta: {
    httpStatus: number | null;
    redirectChain: RedirectHop[];
    /** Non-fatal problems hit during collection, e.g. security.txt timed out. */
    notes: string[];
  };
}
