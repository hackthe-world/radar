/**
 * Single-purpose response header checks.
 *
 * Scored: clickjacking protection (5), X-Content-Type-Options (5),
 * Referrer-Policy (5), Permissions-Policy (5 bonus).
 * Informational: X-XSS-Protection.
 */

import type { ScanContext } from '../context.js';
import { header } from '../context.js';
import { effectiveSources, isWildcardSource } from '../csp.js';
import type { Finding } from '../types.js';
import type { CspSource } from './csp-checks.js';

export function checkClickjacking(context: ScanContext, cspSource: CspSource): Finding {
  const frameAncestors = cspSource.csp ? effectiveSources(cspSource.csp, 'frame-ancestors') : null;
  const xFrameOptions = header(context, 'X-Frame-Options');

  if (frameAncestors !== null && frameAncestors.length > 0 && !frameAncestors.some(isWildcardSource)) {
    return {
      id: 'clickjacking',
      category: 'headers',
      title: 'Clickjacking protection',
      status: 'pass',
      severity: 'info',
      points: { earned: 5, max: 5 },
      description: 'CSP frame-ancestors restricts who may embed this page in a frame.',
      evidence: [{ label: 'frame-ancestors', value: frameAncestors.join(' ') }],
      remediation: null,
    };
  }

  const normalised = xFrameOptions?.trim().toUpperCase() ?? null;
  if (normalised === 'DENY' || normalised === 'SAMEORIGIN') {
    return {
      id: 'clickjacking',
      category: 'headers',
      title: 'Clickjacking protection',
      status: 'pass',
      severity: 'info',
      points: { earned: 4, max: 5 },
      description: `X-Frame-Options is set to ${normalised}. This works everywhere, but CSP frame-ancestors is the modern replacement and allows a precise allowlist.`,
      evidence: [{ label: 'X-Frame-Options', value: xFrameOptions as string }],
      remediation: "Add `frame-ancestors 'self'` (or your allowed embedders) to the CSP and keep X-Frame-Options for older browsers.",
    };
  }

  if (normalised !== null) {
    return {
      id: 'clickjacking',
      category: 'headers',
      title: 'Clickjacking protection',
      status: 'warn',
      severity: 'medium',
      points: { earned: 1, max: 5 },
      description:
        'X-Frame-Options is present but not a value browsers honour. ALLOW-FROM was removed from every major browser; only DENY and SAMEORIGIN take effect.',
      evidence: [{ label: 'X-Frame-Options', value: xFrameOptions as string }],
      remediation: "Replace it with a CSP `frame-ancestors` directive listing the origins allowed to embed the page.",
    };
  }

  return {
    id: 'clickjacking',
    category: 'headers',
    title: 'Clickjacking protection',
    status: 'fail',
    severity: 'medium',
    points: { earned: 0, max: 5 },
    description:
      'Nothing stops another site from loading this page in an invisible frame and tricking visitors into clicking through it.',
    evidence: [],
    remediation: "Send `Content-Security-Policy: frame-ancestors 'self'`, or `X-Frame-Options: DENY` if the page is never embedded.",
  };
}

export function checkContentTypeOptions(context: ScanContext): Finding {
  const raw = header(context, 'X-Content-Type-Options');
  if (raw?.trim().toLowerCase() === 'nosniff') {
    return {
      id: 'x_content_type_options',
      category: 'headers',
      title: 'X-Content-Type-Options',
      status: 'pass',
      severity: 'info',
      points: { earned: 5, max: 5 },
      description: 'Browsers are told not to guess content types, so an uploaded file cannot be reinterpreted as script.',
      evidence: [{ label: 'X-Content-Type-Options', value: raw }],
      remediation: null,
    };
  }
  return {
    id: 'x_content_type_options',
    category: 'headers',
    title: 'X-Content-Type-Options',
    status: 'fail',
    severity: 'medium',
    points: { earned: 0, max: 5 },
    description:
      raw === null
        ? 'The X-Content-Type-Options header is missing, so browsers may sniff a response and run it as a different content type than the server declared.'
        : `X-Content-Type-Options is set to "${raw}", which is not a value browsers act on. Only "nosniff" works.`,
    evidence: raw === null ? [] : [{ label: 'X-Content-Type-Options', value: raw }],
    remediation: 'Send `X-Content-Type-Options: nosniff` on every response.',
  };
}

const STRONG_REFERRER_POLICIES = new Set([
  'no-referrer',
  'same-origin',
  'strict-origin',
  'strict-origin-when-cross-origin',
]);
const WEAK_REFERRER_POLICIES = new Set(['unsafe-url', 'no-referrer-when-downgrade', 'origin-when-cross-origin', 'origin']);

export function checkReferrerPolicy(context: ScanContext): Finding {
  const raw = header(context, 'Referrer-Policy');
  if (raw === null) {
    return {
      id: 'referrer_policy',
      category: 'headers',
      title: 'Referrer Policy',
      status: 'fail',
      severity: 'low',
      points: { earned: 0, max: 5 },
      description:
        'No Referrer-Policy header. Browser defaults vary, and full URLs — including anything sensitive in a query string — can leak to other sites.',
      evidence: [],
      remediation: 'Send `Referrer-Policy: strict-origin-when-cross-origin`.',
    };
  }

  // A comma-separated list is a fallback chain; the last token the browser
  // understands wins, so evaluate that one.
  const tokens = raw
    .split(',')
    .map((token) => token.trim().toLowerCase())
    .filter((token) => token.length > 0);
  const effective = [...tokens].reverse().find((token) => STRONG_REFERRER_POLICIES.has(token) || WEAK_REFERRER_POLICIES.has(token));

  if (effective !== undefined && STRONG_REFERRER_POLICIES.has(effective)) {
    return {
      id: 'referrer_policy',
      category: 'headers',
      title: 'Referrer Policy',
      status: 'pass',
      severity: 'info',
      points: { earned: 5, max: 5 },
      description: `Referrer-Policy is "${effective}", which keeps full URLs from leaking to other origins.`,
      evidence: [{ label: 'Referrer-Policy', value: raw }],
      remediation: null,
    };
  }

  return {
    id: 'referrer_policy',
    category: 'headers',
    title: 'Referrer Policy',
    status: 'warn',
    severity: 'low',
    points: { earned: 2, max: 5 },
    description:
      effective === undefined
        ? 'The Referrer-Policy value is not one browsers recognise, so they fall back to their default.'
        : `Referrer-Policy is "${effective}", which still sends more of the URL to other sites than it needs to.`,
    evidence: [{ label: 'Referrer-Policy', value: raw }],
    remediation: 'Use `strict-origin-when-cross-origin`, or `no-referrer` if you send nothing at all.',
  };
}

/** The one bonus check. Present and parseable adds 5 points on top of 100. */
export function checkPermissionsPolicy(context: ScanContext): Finding {
  const raw = header(context, 'Permissions-Policy');
  if (raw === null) {
    const legacy = header(context, 'Feature-Policy');
    return {
      id: 'permissions_policy',
      category: 'headers',
      title: 'Permissions Policy (bonus)',
      status: 'fail',
      severity: 'low',
      points: { earned: 0, max: 5 },
      description:
        legacy === null
          ? 'No Permissions-Policy header. Powerful browser features — camera, microphone, geolocation, payment — are left at their defaults for the page and everything it embeds.'
          : 'Only the deprecated Feature-Policy header is set. Current browsers ignore it in favour of Permissions-Policy.',
      evidence: legacy === null ? [] : [{ label: 'Feature-Policy', value: legacy }],
      remediation: 'Send `Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()`, keeping any feature the site genuinely uses.',
    };
  }

  const directives = raw
    .split(',')
    .map((part) => part.trim())
    .filter((part) => /^[a-z0-9-]+\s*=/.test(part));

  if (directives.length === 0) {
    return {
      id: 'permissions_policy',
      category: 'headers',
      title: 'Permissions Policy (bonus)',
      status: 'fail',
      severity: 'low',
      points: { earned: 0, max: 5 },
      description: 'A Permissions-Policy header is present but no directive in it parses, so browsers discard it.',
      evidence: [{ label: 'Permissions-Policy', value: raw }],
      remediation: 'Use the `feature=(allowlist)` form, for example `camera=(), geolocation=(self)`.',
    };
  }

  return {
    id: 'permissions_policy',
    category: 'headers',
    title: 'Permissions Policy (bonus)',
    status: 'pass',
    severity: 'info',
    points: { earned: 5, max: 5 },
    description: `Permissions-Policy restricts ${directives.length} browser feature${directives.length === 1 ? '' : 's'}. This is a bonus check worth 5 points above the 100-point base.`,
    evidence: [{ label: 'Permissions-Policy', value: raw }],
    remediation: null,
  };
}

/** Informational only. The header is deprecated and worth no points either way. */
export function checkXssProtection(context: ScanContext): Finding {
  const raw = header(context, 'X-XSS-Protection');
  if (raw === null) {
    return {
      id: 'x_xss_protection',
      category: 'headers',
      title: 'X-XSS-Protection',
      status: 'info',
      severity: 'info',
      points: { earned: 0, max: 0 },
      description:
        'X-XSS-Protection is absent, which is correct for a modern site. Every current browser has removed the auditor this header controlled; Content-Security-Policy replaced it.',
      evidence: [],
      remediation: null,
    };
  }
  const normalised = raw.trim().toLowerCase();
  const isFilterMode = normalised.startsWith('1') && !normalised.includes('mode=block');
  return {
    id: 'x_xss_protection',
    category: 'headers',
    title: 'X-XSS-Protection',
    status: 'info',
    severity: 'info',
    points: { earned: 0, max: 0 },
    description: isFilterMode
      ? 'X-XSS-Protection is set to filter mode. In the browsers that still honoured it, this mode could itself be abused to disable legitimate script. It is deprecated and safe to remove.'
      : 'X-XSS-Protection is set. The header is deprecated and ignored by current browsers; Content-Security-Policy is what protects the page now.',
    evidence: [{ label: 'X-XSS-Protection', value: raw }],
    remediation: null,
  };
}
