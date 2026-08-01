/**
 * Content-Security-Policy checks: presence (20 points) and strength (10 points).
 * Together the single largest block of the base score.
 */

import type { ScanContext } from '../context.js';
import { header } from '../context.js';
import { evaluateCspStrength, parseCsp, type ParsedCsp } from '../csp.js';
import type { Finding } from '../types.js';

export interface CspSource {
  csp: ParsedCsp | null;
  /** True when the policy came from a meta tag rather than a response header. */
  fromMeta: boolean;
  /** A report-only policy was found but is not enforced. */
  reportOnlyRaw: string | null;
}

export function resolveCsp(context: ScanContext): CspSource {
  const headerValue = header(context, 'Content-Security-Policy');
  const reportOnlyRaw = header(context, 'Content-Security-Policy-Report-Only');
  if (headerValue !== null && headerValue.trim() !== '') {
    return { csp: parseCsp(headerValue), fromMeta: false, reportOnlyRaw };
  }
  const metaValue = context.html?.metaCsp ?? null;
  if (metaValue !== null && metaValue.trim() !== '') {
    return { csp: parseCsp(metaValue), fromMeta: true, reportOnlyRaw };
  }
  return { csp: null, fromMeta: false, reportOnlyRaw };
}

export function checkCspPresent(source: CspSource): Finding {
  if (source.csp === null) {
    const description =
      source.reportOnlyRaw !== null
        ? 'Only a report-only Content-Security-Policy is set. It records violations but blocks nothing, so it provides no protection today.'
        : 'No Content-Security-Policy. Nothing constrains which scripts the page may run, which is the difference between a cross-site scripting bug and a cross-site scripting incident.';
    return {
      id: 'csp_present',
      category: 'csp',
      title: 'Content Security Policy',
      status: 'fail',
      severity: 'high',
      points: { earned: 0, max: 20 },
      description,
      evidence:
        source.reportOnlyRaw === null
          ? []
          : [{ label: 'Content-Security-Policy-Report-Only', value: source.reportOnlyRaw }],
      remediation:
        "Start with a report-only policy to find what breaks, then enforce it. A solid baseline is `default-src 'self'; object-src 'none'; base-uri 'self'` plus a nonce on your inline scripts.",
    };
  }

  if (source.fromMeta) {
    return {
      id: 'csp_present',
      category: 'csp',
      title: 'Content Security Policy',
      status: 'warn',
      severity: 'low',
      points: { earned: 15, max: 20 },
      description:
        'A Content-Security-Policy is set, but through a meta tag rather than a response header. Meta policies cannot use frame-ancestors or report-uri, and they only apply once the parser reaches them.',
      evidence: [{ label: '<meta http-equiv="content-security-policy">', value: source.csp.raw }],
      remediation: 'Move the policy to a `Content-Security-Policy` response header.',
    };
  }

  return {
    id: 'csp_present',
    category: 'csp',
    title: 'Content Security Policy',
    status: 'pass',
    severity: 'info',
    points: { earned: 20, max: 20 },
    description: `A Content-Security-Policy header is set with ${source.csp.directives.size} directive${source.csp.directives.size === 1 ? '' : 's'}.`,
    evidence: [{ label: 'Content-Security-Policy', value: source.csp.raw }],
    remediation: null,
  };
}

export function checkCspStrength(source: CspSource): Finding {
  if (source.csp === null) {
    return {
      id: 'csp_strength',
      category: 'csp',
      title: 'CSP strength',
      status: 'fail',
      severity: 'high',
      points: { earned: 0, max: 10 },
      description: 'There is no policy to evaluate.',
      evidence: [],
      remediation: 'Add a Content-Security-Policy first — see the finding above.',
    };
  }

  const { score, weaknesses } = evaluateCspStrength(source.csp);
  const evidence = weaknesses.map((weakness) => ({
    label: weakness.directive,
    value: weakness.detail,
  }));

  if (weaknesses.length === 0) {
    return {
      id: 'csp_strength',
      category: 'csp',
      title: 'CSP strength',
      status: 'pass',
      severity: 'info',
      points: { earned: 10, max: 10 },
      description: 'The policy has no unsafe sources, no wildcards on script or style, and locks down object-src and base-uri.',
      evidence: [{ label: 'Content-Security-Policy', value: source.csp.raw }],
      remediation: null,
    };
  }

  const severe = weaknesses.some((weakness) => weakness.penalty >= 3);
  return {
    id: 'csp_strength',
    category: 'csp',
    title: 'CSP strength',
    status: severe ? 'fail' : 'warn',
    severity: severe ? 'high' : 'medium',
    points: { earned: score, max: 10 },
    description: `The policy exists but ${weaknesses.length} rule${weaknesses.length === 1 ? '' : 's'} weaken it. ${weaknesses[0]?.detail ?? ''}`,
    evidence: [{ label: 'Content-Security-Policy', value: source.csp.raw }, ...evidence],
    remediation:
      "Remove 'unsafe-inline' and 'unsafe-eval' from script-src (use nonces or hashes instead), replace wildcard sources with explicit hosts, and add `object-src 'none'; base-uri 'self'`.",
  };
}
