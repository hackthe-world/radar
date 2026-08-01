/**
 * Structured logging.
 *
 * Workers logs are the only observability surface we have on day one, so every
 * line is JSON with a stable shape. Secrets never reach here: values are passed
 * as named fields and the caller is responsible for not naming a secret.
 */

import type { ApiError } from './errors.js';

type Level = 'info' | 'warn' | 'error';

export interface LogContext {
  requestId: string;
  environment: string;
  route?: string;
  method?: string;
}

function emit(level: Level, context: LogContext, event: string, fields: Record<string, unknown>): void {
  const line = JSON.stringify({ level, event, ...context, ...fields });
  if (level === 'error') console.error(line);
  else if (level === 'warn') console.warn(line);
  else console.log(line);
}

export function logInfo(context: LogContext, event: string, fields: Record<string, unknown> = {}): void {
  emit('info', context, event, fields);
}

export function logWarn(context: LogContext, event: string, fields: Record<string, unknown> = {}): void {
  emit('warn', context, event, fields);
}

/**
 * Log a failed request. `error.internal` is expanded here — this is the only
 * place it is ever read.
 */
export function logApiError(context: LogContext, error: ApiError): void {
  const internal = error.internal;
  emit('error', context, 'request_failed', {
    code: error.code,
    status: error.status,
    message: error.message,
    internalMessage: internal instanceof Error ? internal.message : internal === undefined ? undefined : String(internal),
    stack: internal instanceof Error ? internal.stack : undefined,
  });
}
