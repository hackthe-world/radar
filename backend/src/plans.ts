/**
 * Plan capabilities.
 *
 * This is the single source of truth for what each plan may do. Nothing else in
 * the codebase hardcodes a scan limit, a retention window or a feature flag.
 * Mirrors the plan table in docs/INTENT/NORTH.md.
 */

export const PLANS = ['guest', 'free', 'plus', 'team'] as const;
export type Plan = (typeof PLANS)[number];

/** Plans a `users` row may hold. `guest` is never persisted — it means "no session". */
export const ACCOUNT_PLANS = ['free', 'plus', 'team'] as const;
export type AccountPlan = (typeof ACCOUNT_PLANS)[number];

export interface PlanCapabilities {
  /** Scans allowed per UTC day. */
  scansPerDay: number;
  /**
   * May this plan put an expiry on its own report links?
   *
   * There is no `reportTtlHours` any more, and its absence is the feature:
   * every report Radar stores is permanent, on every plan, guests included. A
   * link that dies is a link nobody forwards, and the north star is reports
   * that get shared — charging for permanence taxed the one behaviour the
   * product wants. Expiry is now something a paid plan *opts into* for a
   * specific report, for the case where the evidence is a client's and should
   * not outlive the engagement.
   */
  temporaryLinks: boolean;
  /** How many sites may be saved. 0 = feature unavailable. */
  savedSites: number;
  /** How many past scans are listed in history. 0 = no history. `null` = unlimited. */
  scanHistory: number | null;
  /** Full evidence bodies vs. truncated snippets. */
  detailedEvidence: boolean;
  /** Per-finding fix instructions. */
  remediationGuidance: boolean;
  /** Findings only available on paid discovery passes. */
  advancedDiscovery: boolean;
  /** JSON/CSV export endpoints. */
  exports: boolean;
}

const CAPABILITIES: Record<Plan, PlanCapabilities> = {
  guest: {
    scansPerDay: 5,
    temporaryLinks: false,
    savedSites: 0,
    scanHistory: 0,
    detailedEvidence: false,
    remediationGuidance: false,
    advancedDiscovery: false,
    exports: false,
  },
  free: {
    scansPerDay: 10,
    temporaryLinks: false,
    savedSites: 3,
    scanHistory: 10,
    detailedEvidence: false,
    remediationGuidance: false,
    advancedDiscovery: false,
    exports: false,
  },
  plus: {
    scansPerDay: 25,
    temporaryLinks: true,
    savedSites: 25,
    scanHistory: null,
    detailedEvidence: true,
    remediationGuidance: true,
    advancedDiscovery: true,
    exports: true,
  },
  team: {
    scansPerDay: 100,
    temporaryLinks: true,
    savedSites: 250,
    scanHistory: null,
    detailedEvidence: true,
    remediationGuidance: true,
    advancedDiscovery: true,
    exports: true,
  },
};

export function capabilitiesFor(plan: Plan): PlanCapabilities {
  return CAPABILITIES[plan];
}

export function isPlan(value: unknown): value is Plan {
  return typeof value === 'string' && (PLANS as readonly string[]).includes(value);
}

/** Coerce a persisted `users.plan` value, defaulting to the safest plan. */
export function accountPlanOrFree(value: unknown): AccountPlan {
  return typeof value === 'string' && (ACCOUNT_PLANS as readonly string[]).includes(value)
    ? (value as AccountPlan)
    : 'free';
}
