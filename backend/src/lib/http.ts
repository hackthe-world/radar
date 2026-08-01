/**
 * Response construction.
 *
 * Radar's API is same-origin: the frontend is served from this same Worker, so
 * there is no CORS allowance here on purpose. Adding one would turn every
 * user's browser into a scan proxy for someone else's site.
 */

import { ApiError, badRequest } from './errors.js';

const SECURITY_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Frame-Options': 'DENY',
  'Cross-Origin-Resource-Policy': 'same-origin',
};

export function json(
  body: unknown,
  init: { status?: number; headers?: Record<string, string> } = {},
): Response {
  const headers = new Headers({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...SECURITY_HEADERS,
    ...(init.headers ?? {}),
  });
  return new Response(JSON.stringify(body), { status: init.status ?? 200, headers });
}

export function errorResponse(error: ApiError, requestId: string): Response {
  return json(
    {
      error: {
        code: error.code,
        message: error.message,
        ...(error.details ?? {}),
      },
      requestId,
    },
    { status: error.status },
  );
}

export function noContent(headers: Record<string, string> = {}): Response {
  return new Response(null, { status: 204, headers: { ...SECURITY_HEADERS, ...headers } });
}

/** Read and parse a JSON body, rejecting anything that is not a plain object. */
export async function readJsonObject(request: Request): Promise<Record<string, unknown>> {
  const contentType = request.headers.get('content-type') ?? '';
  if (!contentType.toLowerCase().includes('application/json')) {
    throw badRequest('Send this request as application/json.');
  }
  let parsed: unknown;
  try {
    parsed = await request.json();
  } catch (cause) {
    throw new ApiError('bad_request', 'Request body is not valid JSON.', { internal: cause });
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw badRequest('Request body must be a JSON object.');
  }
  return parsed as Record<string, unknown>;
}

/** Best-effort client identity for quota + abuse limits. */
export function clientIp(request: Request): string {
  return (
    request.headers.get('CF-Connecting-IP') ??
    request.headers.get('X-Forwarded-For')?.split(',')[0]?.trim() ??
    'unknown'
  );
}
