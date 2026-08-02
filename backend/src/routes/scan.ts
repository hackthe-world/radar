/**
 * Scan endpoints.
 *
 * POST /api/scan        — run a scan and store the report
 * GET  /api/scan/:id    — fetch a stored report, redacted for the caller's plan
 * POST /api/scans/claim — attach guest scans to the signed-in account
 */

import { requireUser } from '../auth.js';
import { consumeQuota, readQuota, refundQuota, subjectKey } from '../data/quota.js';
import { claimScansForUser, findScan, insertScan } from '../data/scans.js';
import { selfHost } from '../env.js';
import { ApiError } from '../lib/errors.js';
import { clientIp, json, readJsonObject } from '../lib/http.js';
import { logInfo, logWarn } from '../lib/log.js';
import { optionalString, requireString } from '../lib/validate.js';
import { capabilitiesFor } from '../plans.js';
import type { RequestContext } from '../router.js';
import { runScan } from '../scanner/index.js';
import type { Transport } from '../scanner/fetcher.js';
import { redactForPlan } from '../scanner/redact.js';
import { parseScanTarget } from '../scanner/target.js';
import { verifyTurnstile } from '../lib/turnstile.js';

/**
 * TEMPORARY. Header that skips the daily scan limit.
 *
 * Exists so the product can be driven end to end during prototyping without a
 * handful of test scans locking the operator out for the rest of the day.
 * Remove before public launch — see docs/DECISIONS/0007-temporary-quota-bypass.md.
 */
const QUOTA_BYPASS_HEADER = 'X-Radar-Quota-Bypass';

function bypassesQuota(context: RequestContext): boolean {
  const configured = context.env.QUOTA_BYPASS_TOKEN;
  if (configured === undefined || configured === '') return false;
  const presented = context.request.headers.get(QUOTA_BYPASS_HEADER);
  if (presented === null || presented.length !== configured.length) return false;
  // Constant-time: this guards a limit, and a length-and-prefix oracle would
  // let someone recover the token a character at a time.
  let diff = 0;
  for (let i = 0; i < configured.length; i += 1) {
    diff |= configured.charCodeAt(i) ^ presented.charCodeAt(i);
  }
  return diff === 0;
}

/** Route same-host requests through the SELF binding so Radar can scan itself. */
function transportFor(context: RequestContext): Transport {
  return { selfHost: selfHost(context.env), selfBinding: context.env.SELF ?? null };
}

export async function postScan(context: RequestContext): Promise<Response> {
  const { request, env, actor, now, log } = context;
  const body = await readJsonObject(request);

  // Validate the target before spending quota — a typo should not cost a scan.
  const target = parseScanTarget(requireString(body, 'url', { max: 255 }));
  const turnstileToken = optionalString(body, 'turnstileToken', { max: 4096 });
  const ip = clientIp(request);

  if (actor.user === null) {
    await verifyTurnstile(env, turnstileToken, ip);
  }

  const key = subjectKey({ userId: actor.user?.id ?? null, ip });
  const bypass = bypassesQuota(context);
  const quota = bypass ? await readQuota(env.DB, key, actor.plan, now) : await consumeQuota(env.DB, key, actor.plan, now);

  if (!bypass && 'allowed' in quota && !quota.allowed) {
    throw new ApiError(
      'quota_exceeded',
      actor.user === null
        ? `Guest scans are limited to ${quota.limit} per day. Create a free account for more.`
        : `You have used all ${quota.limit} scans on your plan today.`,
      { details: { limit: quota.limit, resetsAt: quota.resetsAt, plan: actor.plan } },
    );
  }

  let report;
  try {
    report = await runScan(target, now, transportFor(context));
  } catch (cause) {
    // The scan engine handles unreachable targets internally, so anything thrown
    // here is our bug. Give the quota back.
    if (!bypass) {
      await refundQuota(env.DB, key, now).catch(() => {
        logWarn(log, 'quota_refund_failed', { subjectKey: key });
      });
    }
    throw new ApiError('scan_failed', 'The scan could not be completed. Please try again.', { internal: cause });
  }

  const stored = await insertScan(env.DB, {
    report,
    userId: actor.user?.id ?? null,
    plan: actor.plan,
    now: Math.floor(now.getTime() / 1000),
  });

  logInfo(log, 'scan_completed', {
    scanId: report.id,
    host: report.target.host,
    score: report.score.total,
    grade: report.score.grade,
    durationMs: report.durationMs,
    plan: actor.plan,
    authenticated: actor.user !== null,
    quotaBypassed: bypass,
  });

  return json(
    {
      report: redactForPlan(report, actor.plan),
      reportUrl: `${env.PUBLIC_BASE_URL}/scan/${report.id}`,
      expiresAt: stored.expiresAt,
      quota: {
        used: quota.used,
        limit: quota.limit,
        remaining: quota.remaining,
        resetsAt: quota.resetsAt,
        bypassed: bypass,
      },
    },
    { status: 201 },
  );
}

export async function getScan(context: RequestContext): Promise<Response> {
  const { env, params, actor, now } = context;
  const id = params.id ?? '';
  if (id.length === 0 || id.length > 64) {
    throw new ApiError('not_found', 'That report link is not valid.');
  }

  const lookup = await findScan(env.DB, id, Math.floor(now.getTime() / 1000));

  if (lookup.outcome === 'missing') {
    throw new ApiError('not_found', 'That report does not exist.');
  }
  if (lookup.outcome === 'expired') {
    throw new ApiError('report_expired', 'This report link has expired. Run the scan again to get a fresh one.', {
      details: { expiredAt: lookup.expiredAt },
    });
  }

  const { scan } = lookup;
  // Reports are readable by link — that is the shareable-report feature. What
  // varies by plan is how much of the report comes back, not whether it does.
  // A scan that belongs to an account is read at that account's plan when its
  // owner is asking, so an upgrade retroactively reveals detail.
  const viewerPlan = scan.userId !== null && scan.userId === actor.user?.id ? actor.plan : 'guest';

  return json({
    report: redactForPlan(scan.report, viewerPlan),
    reportUrl: `${env.PUBLIC_BASE_URL}/scan/${scan.id}`,
    createdAt: scan.createdAt,
    expiresAt: scan.expiresAt,
    isOwner: scan.userId !== null && scan.userId === actor.user?.id,
    permanent: capabilitiesFor(viewerPlan).reportTtlHours === null,
  });
}

/**
 * Attach guest scans to the signed-in account.
 *
 * Someone scans as a guest, then signs in; without this the scan is orphaned.
 * Only rows with no owner are claimable, so knowing an id cannot take a scan
 * away from whoever already has it.
 */
export async function claimScans(context: RequestContext): Promise<Response> {
  const user = requireUser(context.actor);
  const body = await readJsonObject(context.request);

  const raw = Array.isArray(body.scanIds) ? body.scanIds : [];
  const scanIds = raw
    .filter((id): id is string => typeof id === 'string' && id.length > 0 && id.length <= 64)
    .slice(0, 20);

  if (scanIds.length === 0) {
    throw new ApiError('bad_request', '"scanIds" must be a non-empty array of report ids.', {
      details: { field: 'scanIds' },
    });
  }

  const claimed = await claimScansForUser(context.env.DB, scanIds, user.id);
  logInfo(context.log, 'scans_claimed', { userId: user.id, requested: scanIds.length, claimed });

  return json({ claimed, requested: scanIds.length });
}
