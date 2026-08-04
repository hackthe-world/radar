/**
 * Pre-sign-in bot challenge.
 *
 * POST /api/auth/challenge — verify a Turnstile token before the frontend opens
 * Clerk's sign-in and sign-up UI.
 *
 * ## What this does and does not protect
 *
 * Radar's own surfaces — the scan forms and the Plus reservation form — post
 * their Turnstile token alongside the request they are protecting, and the
 * handler refuses the work if the token does not verify. That is a real gate:
 * there is no way to get the work done without passing it.
 *
 * Account creation is different. Clerk hosts sign-up, so a bot that skips
 * Radar's UI entirely and talks to Clerk's Frontend API never reaches this
 * Worker. This endpoint therefore gates *Radar's* account-creation UI, which is
 * the path real users take, and nothing more. The control that actually covers
 * Clerk's own surface is Clerk's built-in bot protection — it is Turnstile too,
 * enabled in the Clerk dashboard under User & Authentication → Attack
 * protection. Both are wanted; neither replaces the other.
 *
 * See docs/DECISIONS/0008-turnstile-on-every-unauthenticated-surface.md.
 */

import { json, clientIp, readJsonObject } from '../lib/http.js';
import { verifyTurnstile } from '../lib/turnstile.js';
import { optionalString } from '../lib/validate.js';
import type { RequestContext } from '../router.js';

export async function postAuthChallenge(context: RequestContext): Promise<Response> {
  const body = await readJsonObject(context.request);
  const token = optionalString(body, 'turnstileToken', { max: 4096 });

  // Throws `turnstile_failed` (403) when enforcement is on and the token is
  // missing or rejected; returns silently when enforcement is off, so the
  // frontend gate degrades to a no-op instead of locking sign-in out.
  await verifyTurnstile(context.env, token, clientIp(context.request));

  return json({ passed: true });
}
