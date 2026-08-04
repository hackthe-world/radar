/**
 * Plus early access.
 *
 * POST /api/plus/reserve — join the early-access list
 * GET  /api/plus/status  — how many places are left
 *
 * Collects exactly the five answers the launch plan asks for: email, domain,
 * intended use, customer type and most-wanted paid feature.
 */

import { countReservations, CUSTOMER_TYPES, reservePlusAccess, type ReservationInput } from '../data/reservations.js';
import { clientIp, json, readJsonObject } from '../lib/http.js';
import { logInfo, logWarn } from '../lib/log.js';
import { optionalString, requireEmail, requireEnum } from '../lib/validate.js';
import type { RequestContext } from '../router.js';
import { track } from '../track.js';
import { verifyTurnstile } from '../lib/turnstile.js';

/** The onboarding limit from the launch plan. Real number, not a fake scarcity dial. */
export const EARLY_ACCESS_SEATS = 25;

const PLUS_NOTIFICATION_TO = 'team@radar.hackthe.world';
const PLUS_NOTIFICATION_FROM = 'radar@hackthe.world';

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character] as string);
}

/** Compose the one transactional email emitted for a new reservation. */
export function plusReservationEmail(input: ReservationInput, position: number): Pick<EmailMessageBuilder, 'subject' | 'text' | 'html'> {
  const fields = [
    ['Email', input.email],
    ['Customer type', input.customerType],
    ['Website', input.domain ?? 'Not provided'],
    ['Intended use', input.intendedUse ?? 'Not provided'],
    ['Most wanted feature', input.mostWantedFeature ?? 'Not provided'],
    ['Queue position', String(position)],
  ] as const;
  const text = fields.map(([label, value]) => `${label}: ${value}`).join('\n');
  const html = `<h1>New Radar Plus reservation</h1><dl>${fields
    .map(([label, value]) => `<dt><strong>${escapeHtml(label)}</strong></dt><dd>${escapeHtml(value)}</dd>`)
    .join('')}</dl>`;

  return { subject: `Radar Plus reservation #${position}`, text, html };
}

async function notifyPlusReservation(context: RequestContext, input: ReservationInput, position: number): Promise<void> {
  if (!context.env.EMAIL) {
    logWarn(context.log, 'plus_reservation_email_unavailable', { reservationPosition: position });
    return;
  }

  try {
    const message = plusReservationEmail(input, position);
    await context.env.EMAIL.send({
      to: PLUS_NOTIFICATION_TO,
      from: { email: PLUS_NOTIFICATION_FROM, name: 'Radar' },
      ...message,
    });
    logInfo(context.log, 'plus_reservation_email_sent', { reservationPosition: position });
  } catch (error) {
    logWarn(context.log, 'plus_reservation_email_failed', {
      reservationPosition: position,
      internalMessage: error instanceof Error ? error.message : String(error),
    });
  }
}

export async function reservePlus(context: RequestContext): Promise<Response> {
  const { request, env, actor, now, log } = context;
  const body = await readJsonObject(request);

  await verifyTurnstile(env, typeof body.turnstileToken === 'string' ? body.turnstileToken : null, clientIp(request));

  const email = requireEmail(body);
  const customerType = requireEnum(body, 'customerType', CUSTOMER_TYPES);
  const domain = optionalString(body, 'domain', { max: 255 });
  const intendedUse = optionalString(body, 'intendedUse', { max: 1000 });
  const mostWantedFeature = optionalString(body, 'mostWantedFeature', { max: 200 });

  const reservation = { email, domain, intendedUse, customerType, mostWantedFeature, userId: actor.user?.id ?? null };
  const result = await reservePlusAccess(env.DB, reservation, Math.floor(now.getTime() / 1000));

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
    context.ctx.waitUntil(notifyPlusReservation(context, reservation, result.position));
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
