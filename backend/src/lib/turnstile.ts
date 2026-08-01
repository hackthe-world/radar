/**
 * Cloudflare Turnstile verification.
 *
 * Enforcement is controlled by the REQUIRE_TURNSTILE var so the frontend can be
 * built and shipped before the widget is wired up. When enforcement is on and
 * the secret is missing, scans are refused rather than silently allowed —
 * failing open on an abuse control is how a scanner becomes someone's DDoS tool.
 */

import type { Env } from '../env.js';
import { turnstileRequired } from '../env.js';
import { ApiError } from './errors.js';

const VERIFY_ENDPOINT = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const VERIFY_TIMEOUT_MS = 5_000;

interface SiteVerifyResponse {
  success: boolean;
  'error-codes'?: string[];
}

/**
 * Throws `ApiError('turnstile_failed')` when a required token is absent or
 * rejected. Returns silently when enforcement is off.
 */
export async function verifyTurnstile(env: Env, token: string | null, remoteIp: string): Promise<void> {
  if (!turnstileRequired(env)) return;

  const secret = env.TURNSTILE_SECRET_KEY;
  if (secret === undefined || secret === '') {
    throw new ApiError('internal_error', 'Scanning is temporarily unavailable.', {
      internal: 'REQUIRE_TURNSTILE is "true" but TURNSTILE_SECRET_KEY is not set',
    });
  }
  if (token === null || token === '') {
    throw new ApiError('turnstile_failed', 'Complete the verification challenge and try again.');
  }

  const body = new FormData();
  body.append('secret', secret);
  body.append('response', token);
  if (remoteIp !== 'unknown') body.append('remoteip', remoteIp);

  let response: Response;
  try {
    response = await fetch(VERIFY_ENDPOINT, {
      method: 'POST',
      body,
      signal: AbortSignal.timeout(VERIFY_TIMEOUT_MS),
    });
  } catch (cause) {
    throw new ApiError('turnstile_failed', 'We could not verify that you are human. Try again in a moment.', {
      internal: cause,
    });
  }

  const result = (await response.json()) as SiteVerifyResponse;
  if (!result.success) {
    throw new ApiError('turnstile_failed', 'That verification has expired. Refresh the page and try again.', {
      internal: `siteverify rejected: ${(result['error-codes'] ?? []).join(', ')}`,
    });
  }
}
