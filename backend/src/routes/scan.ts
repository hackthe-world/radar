/**
 * Scan endpoints.
 *
 * POST /api/scan      — run a scan and store the report
 * GET  /api/scan/:id  — fetch a stored report, redacted for the caller's plan
 */

import { consumeQuota, refundQuota, subjectKey } from '../data/quota.js';
import { findScan, insertScan } from '../data/scans.js';
import { ApiError } from '../lib/errors.js';
import { clientIp, json, readJsonObject } from '../lib/http.js';
import { logInfo, logWarn } from '../lib/log.js';
import { optionalString, requireString } from '../lib/validate.js';
import { capabilitiesFor } from '../plans.js';
import type { RequestContext } from '../router.js';
import { runScan } from '../scanner/index.js';
import { redactForPlan } from '../scanner/redact.js';
import { parseScanTarget } from '../scanner/target.js';
import { verifyTurnstile } from '../lib/turnstile.js';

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
  const quota = await consumeQuota(env.DB, key, actor.plan, now);

  if (!quota.allowed) {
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
    report = await runScan(target, now);
  } catch (cause) {
    // The scan engine handles unreachable targets internally, so anything thrown
    // here is our bug. Give the quota back.
    await refundQuota(env.DB, key, now).catch(() => {
      logWarn(log, 'quota_refund_failed', { subjectKey: key });
    });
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
  });

  return json(
    {
      report: redactForPlan(report, actor.plan),
      reportUrl: `${env.PUBLIC_BASE_URL}/scan/${report.id}`,
      expiresAt: stored.expiresAt,
      quota: { used: quota.used, limit: quota.limit, remaining: quota.remaining, resetsAt: quota.resetsAt },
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
  // A scan that belongs to an account is still read at that account's plan when
  // its owner is the one asking, so an upgrade retroactively reveals detail.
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
