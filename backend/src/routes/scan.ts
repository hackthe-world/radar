/**
 * Scan endpoints.
 *
 * POST /api/scan        — run a scan and store the report
 * GET  /api/scan/:id    — fetch a stored report, redacted for the caller's plan
 * POST /api/scans/claim — attach guest scans to the signed-in account
 */

import { effectivePlan, isAdmin, requireUser, type Actor } from '../auth.js';
import { consumeQuota, readQuota, refundQuota, subjectKey } from '../data/quota.js';
import {
  claimScansForUser,
  findScan,
  insertScan,
  readScanOwnership,
  setScanExpiry,
  MAX_EXPIRY_HOURS,
  MIN_EXPIRY_HOURS,
} from '../data/scans.js';
import { selfHost, type Env } from '../env.js';
import { ApiError, toApiError } from '../lib/errors.js';
import { clientIp, json, readJsonObject } from '../lib/http.js';
import { track } from '../track.js';
import { logInfo, logWarn } from '../lib/log.js';
import { optionalString, requireNullableInt, requireString } from '../lib/validate.js';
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

function presentsBypassToken(env: Env, request: Request): boolean {
  const configured = env.QUOTA_BYPASS_TOKEN;
  if (configured === undefined || configured === '') return false;
  const presented = request.headers.get(QUOTA_BYPASS_HEADER);
  if (presented === null || presented.length !== configured.length) return false;
  // Constant-time: this guards a limit, and a length-and-prefix oracle would
  // let someone recover the token a character at a time.
  let diff = 0;
  for (let i = 0; i < configured.length; i += 1) {
    diff |= configured.charCodeAt(i) ^ presented.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * Does this caller scan without spending quota?
 *
 * Two ways in, and they are deliberately different in kind:
 *
 * - **Operator.** An identity in `ADMIN_CLERK_USER_IDS`, proven by a verified
 *   Clerk session. Unmetered because the person who has to scan a hundred sites
 *   to tell whether a scoring change was an improvement is the same person the
 *   daily limit was written to protect the product *from* strangers with. It is
 *   not a plan and it is not for sale — see `plans.ts` for what is.
 * - **Bypass token.** A shared secret in a header, for driving the product
 *   during development without a Clerk session at all. Temporary, and gated on
 *   a secret that production need not set. See DECISIONS/0007.
 *
 * Both fail closed: an unset var and an unset secret each mean "nobody", so a
 * deploy that loses its configuration meters everyone rather than freeing them.
 * Order matters only for cost — `isAdmin` is a string compare on an already
 * resolved actor, so it is the cheaper question and goes first.
 */
export function skipsDailyLimit(env: Env, actor: Actor, request: Request): boolean {
  return isAdmin(env, actor) || presentsBypassToken(env, request);
}

/** Route same-host requests through the SELF binding so Radar can scan itself. */
function transportFor(context: RequestContext): Transport {
  return { selfHost: selfHost(context.env), selfBinding: context.env.SELF ?? null };
}

/**
 * Everything that can turn a scan attempt away, recorded with the reason.
 *
 * The gap between `scan_started` (reported by the page on submit) and
 * `scan_completed` is only interpretable if the refusals in between are counted
 * too — otherwise a wall of guests hitting the daily limit looks identical to a
 * wall of people losing interest. The error code is reused verbatim as the
 * reason so a new failure mode appears in the numbers without anyone
 * remembering to add it here.
 */
async function blockable<T>(context: RequestContext, work: () => Promise<T> | T): Promise<T> {
  try {
    return await work();
  } catch (thrown) {
    track(context, [{ name: 'scan_blocked', props: { reason: toApiError(thrown).code, plan: context.actor.plan } }]);
    throw thrown;
  }
}

export async function postScan(context: RequestContext): Promise<Response> {
  const { request, env, actor, now, log } = context;
  const body = await readJsonObject(request);
  const ip = clientIp(request);

  const { target, quota, bypass } = await blockable(context, async () => {
    // Validate the target before spending quota — a typo should not cost a scan.
    const parsed = parseScanTarget(requireString(body, 'url', { max: 255 }));
    const turnstileToken = optionalString(body, 'turnstileToken', { max: 4096 });

    if (actor.user === null) {
      await verifyTurnstile(env, turnstileToken, ip);
    }

    const key = subjectKey({ userId: actor.user?.id ?? null, ip });
    const skipQuota = skipsDailyLimit(env, actor, request);
    const state = skipQuota
      ? await readQuota(env.DB, key, actor.plan, now)
      : await consumeQuota(env.DB, key, actor.plan, now);

    if (!skipQuota && 'allowed' in state && !state.allowed) {
      throw new ApiError(
        'quota_exceeded',
        actor.user === null
          ? `Guest scans are limited to ${state.limit} per day. Create a free account for more.`
          : `You have used all ${state.limit} scans on your plan today.`,
        { details: { limit: state.limit, resetsAt: state.resetsAt, plan: actor.plan } },
      );
    }

    return { target: parsed, quota: state, bypass: skipQuota };
  });

  const key = subjectKey({ userId: actor.user?.id ?? null, ip });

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
    track(context, [{ name: 'scan_blocked', props: { reason: 'scan_failed', plan: actor.plan } }]);
    throw new ApiError('scan_failed', 'The scan could not be completed. Please try again.', { internal: cause });
  }

  // Served-at, not held: this decides how much of the report comes back in the
  // response body. It no longer decides retention — every scan is stored
  // permanently now, on every plan.
  const servedPlan = effectivePlan(env, actor);

  const stored = await insertScan(env.DB, {
    report,
    userId: actor.user?.id ?? null,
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

  // The scanned host is deliberately absent. It is in `scans` where it belongs,
  // tied to a scan someone asked for; in the analytics table it would be a list
  // of other people's infrastructure. `reachable` carries the same signal for
  // health purposes without naming anyone — see docs/INTENT/METRICS.md.
  track(context, [
    {
      name: 'scan_completed',
      props: {
        grade: report.score.grade,
        score: report.score.total,
        duration_ms: report.durationMs,
        plan: actor.plan,
        reachable: report.meta.httpStatus !== null,
      },
    },
  ]);

  return json(
    {
      report: redactForPlan(report, servedPlan),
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
    throw new ApiError('not_found', 'That audit link is not valid.');
  }

  const lookup = await findScan(env.DB, id, Math.floor(now.getTime() / 1000));

  if (lookup.outcome === 'missing') {
    throw new ApiError('not_found', 'That audit does not exist.');
  }
  if (lookup.outcome === 'expired') {
    // Worth counting on its own: a rising expired-link rate means people are
    // coming back to reports after the window, which is an argument for longer
    // links rather than a bug.
    track(context, [{ name: 'report_expired_hit', props: { plan: actor.plan } }]);
    throw new ApiError('report_expired', 'This audit link has expired. Run the scan again to get a fresh one.', {
      details: { expiredAt: lookup.expiredAt },
    });
  }

  const { scan } = lookup;
  // Reports are readable by link — that is the shareable-report feature. What
  // varies by plan is how much of the report comes back, not whether it does.
  // A scan that belongs to an account is read at that account's plan when its
  // owner is asking, so an upgrade retroactively reveals detail.
  const viewerPlan = scan.userId !== null && scan.userId === actor.user?.id ? effectivePlan(env, actor) : 'guest';
  const isOwner = scan.userId !== null && scan.userId === actor.user?.id;

  // The north star in docs/INTENT/METRICS.md is "scans that produce a shared or
  // saved report", and `is_owner` is the half of it that can be measured without
  // asking the browser anything: a report opened by someone who is not the
  // scanner is a link that travelled.
  track(context, [
    {
      name: 'report_viewed',
      surface: 'scan',
      props: {
        is_owner: isOwner,
        plan: actor.plan,
        age_hours: Math.round(((Math.floor(now.getTime() / 1000) - scan.createdAt) / 3600) * 10) / 10,
      },
    },
  ]);

  return json({
    report: redactForPlan(scan.report, viewerPlan),
    reportUrl: `${env.PUBLIC_BASE_URL}/scan/${scan.id}`,
    createdAt: scan.createdAt,
    expiresAt: scan.expiresAt,
    isOwner,
    // A property of this row, not of whoever is reading it. Expiry is now set
    // per report by its owner, so asking the plan table would answer a question
    // about the viewer when the link's own lifetime is what was asked.
    permanent: scan.expiresAt === null,
    // Whether to offer the control at all. Non-owners never see it, and a plan
    // without `temporaryLinks` is told what it would buy rather than shown a
    // control that refuses.
    canSetExpiry: isOwner && capabilitiesFor(viewerPlan).temporaryLinks,
  });
}

/**
 * Set or clear a report's expiry.
 *
 * PATCH /api/scan/:id/expiry  { "expiresInHours": 24 }   — expires in a day
 *                             { "expiresInHours": null } — permanent again
 *
 * Owner only, and only a plan with `temporaryLinks` may set one. Clearing is
 * always allowed: permanent is the default every report starts at, so restoring
 * it can never be the thing someone has to pay for — and a plan that lapses must
 * not strand a report on a countdown its owner can no longer stop.
 */
export async function patchScanExpiry(context: RequestContext): Promise<Response> {
  const { env, params, actor, now, log } = context;
  const user = requireUser(actor);
  const id = params.id ?? '';
  if (id.length === 0 || id.length > 64) {
    throw new ApiError('not_found', 'That audit link is not valid.');
  }

  const body = await readJsonObject(context.request);
  const hours = requireNullableInt(body, 'expiresInHours', {
    min: MIN_EXPIRY_HOURS,
    max: MAX_EXPIRY_HOURS,
  });

  // Read ownership before the capability check so a stranger poking at ids gets
  // "not found" either way, rather than learning which ids exist by the
  // difference between 404 and 403.
  const owned = await readScanOwnership(env.DB, id);
  if (owned === null || owned.userId !== user.id) {
    throw new ApiError('not_found', 'That audit does not exist.');
  }

  if (hours !== null && !capabilitiesFor(effectivePlan(env, actor)).temporaryLinks) {
    throw new ApiError(
      'plan_required',
      'Expiring links are part of Plus. Your audit links are permanent, which is the default on every plan.',
      { details: { plan: actor.plan } },
    );
  }

  const seconds = Math.floor(now.getTime() / 1000);
  const expiresAt = hours === null ? null : seconds + hours * 3600;
  await setScanExpiry(env.DB, id, user.id, expiresAt);

  logInfo(log, 'scan_expiry_set', { scanId: id, userId: user.id, expiresAt });
  track(context, [{ name: 'report_expiry_set', props: { plan: actor.plan, permanent: expiresAt === null } }]);

  return json({ expiresAt, permanent: expiresAt === null });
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
