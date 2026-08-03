/**
 * Plus early access.
 *
 * POST /api/plus/reserve — join the early-access list
 * GET  /api/plus/status  — how many places are left
 *
 * Collects exactly the five answers the launch plan asks for: email, domain,
 * intended use, customer type and most-wanted paid feature.
 */

import { countReservations, CUSTOMER_TYPES, reservePlusAccess } from '../data/reservations.js';
import { clientIp, json, readJsonObject } from '../lib/http.js';
import { logInfo } from '../lib/log.js';
import { optionalString, requireEmail, requireEnum } from '../lib/validate.js';
import type { RequestContext } from '../router.js';
import { track } from '../track.js';
import { verifyTurnstile } from '../lib/turnstile.js';

/** The onboarding limit from the launch plan. Real number, not a fake scarcity dial. */
export const EARLY_ACCESS_SEATS = 25;

export async function reservePlus(context: RequestContext): Promise<Response> {
  const { request, env, actor, now, log } = context;
  const body = await readJsonObject(request);

  await verifyTurnstile(env, typeof body.turnstileToken === 'string' ? body.turnstileToken : null, clientIp(request));

  const email = requireEmail(body);
  const customerType = requireEnum(body, 'customerType', CUSTOMER_TYPES);
  const domain = optionalString(body, 'domain', { max: 255 });
  const intendedUse = optionalString(body, 'intendedUse', { max: 1000 });
  const mostWantedFeature = optionalString(body, 'mostWantedFeature', { max: 200 });

  const result = await reservePlusAccess(
    env.DB,
    { email, domain, intendedUse, customerType, mostWantedFeature, userId: actor.user?.id ?? null },
    Math.floor(now.getTime() / 1000),
  );

  logInfo(log, 'plus_reservation', {
    reservationId: result.id,
    position: result.position,
    customerType,
    repeat: result.alreadyReserved,
  });

  // Only a first reservation is a conversion. Someone editing their answers is
  // not a second customer, and counting it would inflate the one number the
  // "keep building this?" decision leans on hardest.
  if (!result.alreadyReserved) {
    track(context, [{ name: 'plus_reserved', surface: 'plus', props: { customer_type: customerType, position: result.position } }]);
  }

  return json(
    {
      reserved: true,
      alreadyReserved: result.alreadyReserved,
      position: result.position,
      withinFirstSeats: result.position <= EARLY_ACCESS_SEATS,
      seats: EARLY_ACCESS_SEATS,
    },
    { status: result.alreadyReserved ? 200 : 201 },
  );
}

export async function plusStatus(context: RequestContext): Promise<Response> {
  const total = await countReservations(context.env.DB);
  return json({
    seats: EARLY_ACCESS_SEATS,
    reserved: total,
    remaining: Math.max(0, EARLY_ACCESS_SEATS - total),
    open: total < EARLY_ACCESS_SEATS,
  });
}
