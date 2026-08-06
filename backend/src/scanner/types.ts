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
  /** `base + bonus`. May exceed `max` — that is what earning the bonus looks like. */
  total: number;
  /**
   * The denominator to print, always 100. Deliberately *not* the highest
   * reachable total: a site that earns the bonus scores 101–105 out of 100, and
   * flattening that to 105/105 would hide the thing the bonus exists to show.
   */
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

/**
 * Whether this report carries a grade.
 *
 * `unscannable` is not a failure of the scan — it is the scan's honest result
 * when Radar never received the site's homepage. The findings are still present
 * and still describe what came back; what is withheld is the claim that any of
 * it describes the site. See `docs/DECISIONS/0010-no-grade-without-a-page.md`.
 */
export type ScanOutcome = 'graded' | 'unscannable';

/** Why Radar could not grade a target. `null` means it could. */
export type UnscannableReason = 'unreachable' | 'no_page_served';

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
  outcome: ScanOutcome;
  /**
   * Why there is no grade. Null when `outcome` is `graded`.
   *
   * Consumers must branch on `outcome`, never on the score: `score` stays
   * populated so the row satisfies its NOT NULL columns and so a scan is still
   * debuggable, but on an unscannable report it describes a bot wall.
   */
  unscannableReason: UnscannableReason | null;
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
