/**
 * Cookie flag checks. Worth 15 base points, split evenly across the three
 * flags that matter: Secure, HttpOnly and SameSite.
 *
 * A site that sets no cookies scores full marks — there is nothing to
 * misconfigure — and is reported as not applicable so the report stays honest.
 */

import type { ScanContext } from '../context.js';
import type { Evidence, Finding } from '../types.js';

interface ParsedCookie {
  name: string;
  secure: boolean;
  httpOnly: boolean;
  sameSite: string | null;
  raw: string;
}

function parseSetCookie(raw: string): ParsedCookie {
  const segments = raw.split(';').map((segment) => segment.trim());
  const nameValue = segments[0] ?? '';
  const name = nameValue.slice(0, nameValue.indexOf('=') === -1 ? undefined : nameValue.indexOf('='));
  let secure = false;
  let httpOnly = false;
  let sameSite: string | null = null;

  for (const segment of segments.slice(1)) {
    const lower = segment.toLowerCase();
    if (lower === 'secure') secure = true;
    else if (lower === 'httponly') httpOnly = true;
    else if (lower.startsWith('samesite=')) sameSite = segment.slice('samesite='.length).trim().toLowerCase();
  }

  return { name: name.trim() || '(unnamed)', secure, httpOnly, sameSite, raw };
}

const POINTS_PER_FLAG = 5;

export function checkCookies(context: ScanContext): Finding {
  // A site Radar could not reach has not proven anything. Awarding the
  // "no cookies to misconfigure" full marks here would hand 15 points to a
  // domain that does not resolve.
  if (!context.https.reachable) {
    return {
      id: 'cookies',
      category: 'cookies',
      title: 'Secure cookie configuration',
      status: 'fail',
      severity: 'medium',
      points: { earned: 0, max: 15 },
      description: 'Radar could not load the site over HTTPS, so cookie flags could not be checked.',
      evidence: [],
      remediation: 'Make the site reachable over HTTPS, then re-scan.',
    };
  }

  const rawCookies = context.https.setCookies;

  if (rawCookies.length === 0) {
    return {
      id: 'cookies',
      category: 'cookies',
      title: 'Secure cookie configuration',
      status: 'not_applicable',
      severity: 'info',
      points: { earned: 15, max: 15 },
      description: 'The homepage sets no cookies, so there are no cookie flags to get wrong. Full marks.',
      evidence: [],
      remediation: null,
    };
  }

  const cookies = rawCookies.map(parseSetCookie);
  const missingSecure = cookies.filter((cookie) => !cookie.secure);
  const missingHttpOnly = cookies.filter((cookie) => !cookie.httpOnly);
  const missingSameSite = cookies.filter((cookie) => cookie.sameSite === null);
  // SameSite=None without Secure is rejected outright by current browsers, so
  // the cookie silently stops working — worse than a missing flag.
  const noneWithoutSecure = cookies.filter((cookie) => cookie.sameSite === 'none' && !cookie.secure);

  const earned =
    (missingSecure.length === 0 ? POINTS_PER_FLAG : 0) +
    (missingHttpOnly.length === 0 ? POINTS_PER_FLAG : 0) +
    (missingSameSite.length === 0 && noneWithoutSecure.length === 0 ? POINTS_PER_FLAG : 0);

  const evidence: Evidence[] = cookies.map((cookie) => ({
    label: `Set-Cookie: ${cookie.name}`,
    value: `Secure=${cookie.secure ? 'yes' : 'no'}, HttpOnly=${cookie.httpOnly ? 'yes' : 'no'}, SameSite=${cookie.sameSite ?? 'not set'}`,
  }));

  if (earned === 15) {
    return {
      id: 'cookies',
      category: 'cookies',
      title: 'Secure cookie configuration',
      status: 'pass',
      severity: 'info',
      points: { earned, max: 15 },
      description: `All ${cookies.length} cookie${cookies.length === 1 ? '' : 's'} set on the homepage carry Secure, HttpOnly and SameSite.`,
      evidence,
      remediation: null,
    };
  }

  const problems: string[] = [];
  if (missingSecure.length > 0) {
    problems.push(
      `${missingSecure.length} cookie${missingSecure.length === 1 ? '' : 's'} missing Secure, so ${missingSecure.length === 1 ? 'it' : 'they'} can be sent over plain HTTP`,
    );
  }
  if (missingHttpOnly.length > 0) {
    problems.push(
      `${missingHttpOnly.length} missing HttpOnly, so page JavaScript — including anything injected — can read ${missingHttpOnly.length === 1 ? 'it' : 'them'}`,
    );
  }
  if (missingSameSite.length > 0) {
    problems.push(`${missingSameSite.length} missing SameSite, leaving cross-site request forgery easier than it needs to be`);
  }
  if (noneWithoutSecure.length > 0) {
    problems.push(`${noneWithoutSecure.length} using SameSite=None without Secure, which current browsers reject outright`);
  }

  const critical = missingSecure.length > 0 || noneWithoutSecure.length > 0;
  return {
    id: 'cookies',
    category: 'cookies',
    title: 'Secure cookie configuration',
    status: critical ? 'fail' : 'warn',
    severity: critical ? 'high' : 'medium',
    points: { earned, max: 15 },
    description: `Of ${cookies.length} cookie${cookies.length === 1 ? '' : 's'} set on the homepage: ${problems.join('; ')}.`,
    evidence,
    remediation:
      'Set `Secure; HttpOnly; SameSite=Lax` on every cookie. Use SameSite=None only for genuine cross-site cookies, and always pair it with Secure. Drop HttpOnly only on cookies your own client-side code must read.',
  };
}
