/**
 * Error model.
 *
 * Two rules, no exceptions:
 *   1. Users see a stable `code` and a sentence they can act on.
 *   2. Internal detail (stack traces, binding names, upstream bodies) is logged,
 *      never serialised into a response.
 */

export type ApiErrorCode =
  | 'bad_request'
  | 'invalid_target'
  | 'unauthorized'
  | 'forbidden'
  | 'not_found'
  | 'method_not_allowed'
  | 'report_expired'
  | 'rate_limited'
  | 'quota_exceeded'
  | 'turnstile_failed'
  | 'plan_required'
  | 'limit_reached'
  | 'scan_failed'
  | 'upstream_unreachable'
  | 'mail_unavailable'
  | 'internal_error';

const STATUS_BY_CODE: Record<ApiErrorCode, number> = {
  bad_request: 400,
  invalid_target: 400,
  unauthorized: 401,
  forbidden: 403,
  not_found: 404,
  method_not_allowed: 405,
  report_expired: 410,
  rate_limited: 429,
  quota_exceeded: 429,
  turnstile_failed: 403,
  plan_required: 402,
  limit_reached: 409,
  scan_failed: 502,
  upstream_unreachable: 502,
  mail_unavailable: 503,
  internal_error: 500,
};

export class ApiError extends Error {
  readonly code: ApiErrorCode;
  readonly status: number;
  /** Extra user-safe fields merged into the response body. */
  readonly details: Record<string, unknown> | undefined;
  /** Never leaves the Worker. Written to logs only. */
  readonly internal: unknown;

  constructor(
    code: ApiErrorCode,
    message: string,
    options: { details?: Record<string, unknown>; internal?: unknown } = {},
  ) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = STATUS_BY_CODE[code];
    this.details = options.details;
    this.internal = options.internal;
  }
}

export function badRequest(message: string, details?: Record<string, unknown>): ApiError {
  return new ApiError('bad_request', message, { details });
}

export function unauthorized(message = 'Sign in to continue.'): ApiError {
  return new ApiError('unauthorized', message);
}

export function notFound(message = 'Not found.'): ApiError {
  return new ApiError('not_found', message);
}

/** Wrap anything thrown into an ApiError without leaking its contents. */
export function toApiError(thrown: unknown): ApiError {
  if (thrown instanceof ApiError) return thrown;
  return new ApiError('internal_error', 'Something went wrong on our side.', {
    internal: thrown,
  });
}
