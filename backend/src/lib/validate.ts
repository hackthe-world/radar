/**
 * Boundary validation.
 *
 * Every value that arrives from a client passes through one of these before it
 * reaches D1, a fetch, or a template. Frontend validation is a convenience for
 * the user; this is the one that counts.
 */

import { badRequest } from './errors.js';

export function requireString(
  source: Record<string, unknown>,
  field: string,
  options: { min?: number; max: number },
): string {
  const raw = source[field];
  if (typeof raw !== 'string') {
    throw badRequest(`"${field}" is required and must be text.`, { field });
  }
  const value = raw.trim();
  const min = options.min ?? 1;
  if (value.length < min) {
    throw badRequest(`"${field}" must be at least ${min} character${min === 1 ? '' : 's'}.`, { field });
  }
  if (value.length > options.max) {
    throw badRequest(`"${field}" must be ${options.max} characters or fewer.`, { field });
  }
  return value;
}

export function optionalString(
  source: Record<string, unknown>,
  field: string,
  options: { max: number },
): string | null {
  const raw = source[field];
  if (raw === undefined || raw === null || raw === '') return null;
  if (typeof raw !== 'string') {
    throw badRequest(`"${field}" must be text.`, { field });
  }
  const value = raw.trim();
  if (value.length === 0) return null;
  if (value.length > options.max) {
    throw badRequest(`"${field}" must be ${options.max} characters or fewer.`, { field });
  }
  return value;
}

/**
 * A field that must be present, and is either `null` or a whole number in range.
 *
 * `null` is a value here rather than an absence. `{"expiresInHours": null}` says
 * "make this permanent"; omitting the field says nothing at all. Those are
 * different requests and only one of them is answerable, so `undefined` is
 * rejected while `null` passes straight through.
 */
export function requireNullableInt(
  source: Record<string, unknown>,
  field: string,
  options: { min: number; max: number },
): number | null {
  const raw = source[field];
  if (raw === null) return null;
  if (typeof raw !== 'number' || !Number.isInteger(raw)) {
    throw badRequest(`"${field}" must be a whole number of hours, or null.`, { field });
  }
  if (raw < options.min || raw > options.max) {
    throw badRequest(`"${field}" must be between ${options.min} and ${options.max}.`, { field });
  }
  return raw;
}

export function requireEnum<T extends string>(
  source: Record<string, unknown>,
  field: string,
  allowed: readonly T[],
): T {
  const raw = source[field];
  if (typeof raw !== 'string' || !(allowed as readonly string[]).includes(raw)) {
    throw badRequest(`"${field}" must be one of: ${allowed.join(', ')}.`, { field });
  }
  return raw as T;
}

/**
 * Practical email validation: one @, a dot-bearing domain, no whitespace, no
 * control characters. Deliverability is proven by the magic link arriving, not
 * by a regex.
 */
const EMAIL_PATTERN = /^[^\s@<>"'\\;,]{1,64}@[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/i;

export function requireEmail(source: Record<string, unknown>, field = 'email'): string {
  const value = requireString(source, field, { max: 254 }).toLowerCase();
  if (!EMAIL_PATTERN.test(value)) {
    throw badRequest('That email address does not look valid.', { field });
  }
  return value;
}

export function parsePositiveInt(raw: string | null, fallback: number, max: number): number {
  if (raw === null) return fallback;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed < 1) return fallback;
  return Math.min(parsed, max);
}
