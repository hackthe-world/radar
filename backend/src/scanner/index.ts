/**
 * Scan orchestration: observe once, then run every check against what was seen.
 *
 * Adding a check means adding it to `runChecks` and, if it scores, to
 * `BASE_POINT_BUDGET` in scoring.ts. The test suite fails if those disagree.
 */

import { collect } from './collect.js';
import { unscannableReason, type ScanContext } from './context.js';
import { checkContentTypeOptions, checkClickjacking, checkPermissionsPolicy, checkReferrerPolicy, checkXssProtection } from './checks/headers.js';
import { checkCookies } from './checks/cookies.js';
import { checkCors } from './checks/cors.js';
import { checkCspPresent, checkCspStrength, resolveCsp } from './checks/csp-checks.js';
import { checkDirectoryListing, checkSecurityTxt, checkServerDisclosure } from './checks/disclosure.js';
import { checkHsts, checkHttpRedirect, checkHttpsEnabled, checkRedirectChain } from './checks/transport.js';
import { checkMixedContent, checkSubresourceIntegrity } from './checks/content.js';
import { DIRECT_TRANSPORT, type Transport } from './fetcher.js';
import { generateId } from '../lib/crypto.js';
import { scoreFindings, summarise } from './scoring.js';
import { detectTechnology } from './technology.js';
import type { ScanTarget } from './target.js';
import type { Finding, ScanReport } from './types.js';

/**
 * Bump on any change that alters a score for the same input. Stored on every
 * scan row so old reports stay explainable after the engine moves on.
 */
export const ENGINE_VERSION = '1.0.0';

/** Report order. This is the order the frontend renders findings in. */
export function runChecks(context: ScanContext): Finding[] {
  const csp = resolveCsp(context);
  return [
    checkHttpsEnabled(context),
    checkHttpRedirect(context),
    checkRedirectChain(context),
    checkHsts(context),
    checkCspPresent(csp),
    checkCspStrength(csp),
    checkCookies(context),
    checkClickjacking(context, csp),
    checkContentTypeOptions(context),
    checkReferrerPolicy(context),
    checkMixedContent(context),
    checkCors(context),
    checkPermissionsPolicy(context),
    // Informational — no points, reported after the scored checks.
    checkXssProtection(context),
    checkSubresourceIntegrity(context),
    checkSecurityTxt(context),
    checkDirectoryListing(context),
    checkServerDisclosure(context),
  ];
}

/** Build a full report for a validated target. Never throws on an unreachable site. */
export async function runScan(
  target: ScanTarget,
  now: Date = new Date(),
  transport: Transport = DIRECT_TRANSPORT,
): Promise<ScanReport> {
  const startedAt = Date.now();
  const context = await collect(target, transport);
  const findings = runChecks(context);
  // A grade is a claim about a site. Radar makes none when it never saw one.
  const reason = unscannableReason(context.https);

  return {
    id: generateId(),
    engineVersion: ENGINE_VERSION,
    target: {
      input: target.input,
      url: target.url,
      host: target.host,
      finalUrl: context.https.finalUrl,
    },
    scannedAt: now.toISOString(),
    durationMs: Date.now() - startedAt,
    outcome: reason === null ? 'graded' : 'unscannable',
    unscannableReason: reason,
    score: scoreFindings(findings),
    summary: summarise(findings),
    findings,
    technology: detectTechnology(context),
    meta: {
      httpStatus: context.https.status,
      redirectChain: context.https.chain,
      notes: context.notes,
    },
  };
}
