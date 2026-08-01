/**
 * Transport-layer checks: HTTPS availability, the http→https redirect, the
 * shape of the redirect chain, and HSTS.
 *
 * Worth 25 of the 100 base points.
 */

import type { ScanContext } from '../context.js';
import { header } from '../context.js';
import type { Finding } from '../types.js';

export function checkHttpsEnabled(context: ScanContext): Finding {
  const { reachable, failureReason } = context.https;
  if (reachable) {
    return {
      id: 'https_enabled',
      category: 'transport',
      title: 'HTTPS enabled',
      status: 'pass',
      severity: 'info',
      points: { earned: 5, max: 5 },
      description: 'The site answered over HTTPS with a certificate this scanner accepted.',
      evidence: [{ label: 'Scanned URL', value: context.https.finalUrl ?? context.target.url }],
      remediation: null,
    };
  }
  return {
    id: 'https_enabled',
    category: 'transport',
    title: 'HTTPS enabled',
    status: 'fail',
    severity: 'critical',
    points: { earned: 0, max: 5 },
    description: `Radar could not complete an HTTPS request: ${failureReason ?? 'the request failed'}. Everything sent to this site may be readable in transit.`,
    evidence: [{ label: 'Attempted URL', value: context.target.url }],
    remediation:
      'Serve the site over HTTPS with a certificate valid for this hostname. Cloudflare, Let’s Encrypt and most hosts issue one free.',
  };
}

export function checkHttpRedirect(context: ScanContext): Finding {
  const { attempted, reachable, status, location } = context.http;

  if (!attempted || !reachable) {
    return {
      id: 'http_to_https',
      category: 'transport',
      title: 'HTTP redirects to HTTPS',
      status: 'not_applicable',
      severity: 'info',
      points: { earned: 5, max: 5 },
      description:
        'The site did not answer on plain HTTP at all, so there is no insecure entry point to redirect. Full marks.',
      evidence: [{ label: 'HTTP probe', value: `http://${context.target.host}/ did not respond` }],
      remediation: null,
    };
  }

  const redirectsToHttps = location !== null && location.toLowerCase().startsWith('https://');
  const isPermanent = status === 301 || status === 308;
  const isTemporary = status === 302 || status === 303 || status === 307;

  if (redirectsToHttps && isPermanent) {
    return {
      id: 'http_to_https',
      category: 'transport',
      title: 'HTTP redirects to HTTPS',
      status: 'pass',
      severity: 'info',
      points: { earned: 5, max: 5 },
      description: 'Plain HTTP requests are permanently redirected to HTTPS.',
      evidence: [{ label: `HTTP ${status}`, value: `Location: ${location}` }],
      remediation: null,
    };
  }
  if (redirectsToHttps && isTemporary) {
    return {
      id: 'http_to_https',
      category: 'transport',
      title: 'HTTP redirects to HTTPS',
      status: 'warn',
      severity: 'low',
      points: { earned: 3, max: 5 },
      description:
        'HTTP redirects to HTTPS, but with a temporary status. Browsers will not cache it, so every visitor makes one insecure request first.',
      evidence: [{ label: `HTTP ${status}`, value: `Location: ${location}` }],
      remediation: 'Change the redirect to 301 (or 308) so browsers remember it.',
    };
  }
  return {
    id: 'http_to_https',
    category: 'transport',
    title: 'HTTP redirects to HTTPS',
    status: 'fail',
    severity: 'high',
    points: { earned: 0, max: 5 },
    description:
      'The site serves content over plain HTTP without redirecting to HTTPS. Anyone on the network path can read or modify those responses.',
    evidence: [
      { label: `HTTP ${status ?? 'response'}`, value: location === null ? 'No Location header' : `Location: ${location}` },
    ],
    remediation:
      'Redirect every plain-HTTP request to the HTTPS equivalent with a 301. On Cloudflare, enable "Always Use HTTPS".',
  };
}

export function checkRedirectChain(context: ScanContext): Finding {
  const { chain, looped, exhausted, downgraded, reachable } = context.https;
  const hops = Math.max(0, chain.length - 1);

  // Only judge the chain if it actually terminated somewhere. A site that never
  // responded has no chain to call safe, and scoring it as one would reward an
  // unreachable domain.
  if (!reachable && !downgraded && !looped && !exhausted) {
    return {
      id: 'redirect_chain',
      category: 'transport',
      title: 'Redirect-chain safety',
      status: 'fail',
      severity: 'medium',
      points: { earned: 0, max: 5 },
      description: 'Radar could not reach a final response over HTTPS, so the redirect chain could not be evaluated.',
      evidence: chain.map((hop) => ({ label: `${hop.status} ${hop.url}`, value: hop.location ?? 'no Location header' })),
      remediation: 'Make the site reachable over HTTPS, then re-scan.',
    };
  }
  const evidence = chain.map((hop) => ({
    label: `${hop.status} ${hop.url}`,
    value: hop.location ?? 'final response',
  }));

  if (downgraded) {
    return {
      id: 'redirect_chain',
      category: 'transport',
      title: 'Redirect-chain safety',
      status: 'fail',
      severity: 'high',
      points: { earned: 0, max: 5 },
      description:
        'The redirect chain drops from HTTPS to plain HTTP. That hands the entire request to the network, no matter how it started.',
      evidence,
      remediation: 'Remove the HTTP hop so the chain stays on HTTPS end to end.',
    };
  }
  if (looped) {
    return {
      id: 'redirect_chain',
      category: 'transport',
      title: 'Redirect-chain safety',
      status: 'fail',
      severity: 'medium',
      points: { earned: 0, max: 5 },
      description: 'The redirect chain returns to a URL it already visited, so it never resolves.',
      evidence,
      remediation: 'Find the rule that redirects back on itself — usually a www or trailing-slash rule fighting another.',
    };
  }
  if (exhausted) {
    return {
      id: 'redirect_chain',
      category: 'transport',
      title: 'Redirect-chain safety',
      status: 'fail',
      severity: 'medium',
      points: { earned: 0, max: 5 },
      description: 'The chain was still redirecting after 5 hops. Radar stopped following it.',
      evidence,
      remediation: 'Collapse the redirects so visitors reach the final page in one hop.',
    };
  }
  if (hops <= 1) {
    return {
      id: 'redirect_chain',
      category: 'transport',
      title: 'Redirect-chain safety',
      status: 'pass',
      severity: 'info',
      points: { earned: 5, max: 5 },
      description:
        hops === 0 ? 'The site answered directly with no redirects.' : 'The site resolved in a single redirect.',
      evidence,
      remediation: null,
    };
  }
  return {
    id: 'redirect_chain',
    category: 'transport',
    title: 'Redirect-chain safety',
    status: 'warn',
    severity: 'low',
    points: { earned: hops <= 3 ? 3 : 1, max: 5 },
    description: `The site takes ${hops} redirects to resolve. Each hop is another chance to lose headers, cookies or the request itself.`,
    evidence,
    remediation: 'Collapse the chain — usually the www and HTTPS rules can be combined into one redirect.',
  };
}

const ONE_YEAR_SECONDS = 31_536_000;
const SIX_MONTHS_SECONDS = 15_768_000;
const ONE_DAY_SECONDS = 86_400;

export function checkHsts(context: ScanContext): Finding {
  const raw = header(context, 'Strict-Transport-Security');

  if (raw === null) {
    return {
      id: 'hsts',
      category: 'transport',
      title: 'HTTP Strict Transport Security',
      status: 'fail',
      severity: 'high',
      points: { earned: 0, max: 10 },
      description:
        'No Strict-Transport-Security header. A visitor’s first request each session can still be downgraded to plain HTTP before any redirect fires.',
      evidence: [],
      remediation:
        'Send `Strict-Transport-Security: max-age=31536000; includeSubDomains`. Confirm every subdomain is HTTPS-ready first, because the header is hard to take back.',
    };
  }

  const directives = raw.toLowerCase();
  const maxAgeMatch = /max-age\s*=\s*"?(\d+)"?/.exec(directives);
  const maxAge = maxAgeMatch?.[1] !== undefined ? Number.parseInt(maxAgeMatch[1], 10) : 0;
  const includeSubDomains = directives.includes('includesubdomains');
  const preload = directives.includes('preload');

  let earned: number;
  if (maxAge >= SIX_MONTHS_SECONDS) earned = 8;
  else if (maxAge >= ONE_DAY_SECONDS) earned = 5;
  else if (maxAge > 0) earned = 2;
  else earned = 0;

  if (earned > 0) {
    if (includeSubDomains) earned += 1;
    if (preload) earned += 1;
  }
  earned = Math.min(10, earned);

  const evidence = [{ label: 'Strict-Transport-Security', value: raw }];

  if (earned >= 9) {
    return {
      id: 'hsts',
      category: 'transport',
      title: 'HTTP Strict Transport Security',
      status: 'pass',
      severity: 'info',
      points: { earned, max: 10 },
      description: `HSTS is set for ${maxAge.toLocaleString('en-US')} seconds${includeSubDomains ? ', covering subdomains' : ''}${preload ? ', with preload' : ''}.`,
      evidence,
      remediation: null,
    };
  }
  if (earned === 0) {
    return {
      id: 'hsts',
      category: 'transport',
      title: 'HTTP Strict Transport Security',
      status: 'fail',
      severity: 'high',
      points: { earned: 0, max: 10 },
      description: 'The Strict-Transport-Security header is present but has no usable max-age, so browsers ignore it.',
      evidence,
      remediation: 'Set a real duration: `Strict-Transport-Security: max-age=31536000; includeSubDomains`.',
    };
  }

  const gaps: string[] = [];
  if (maxAge < ONE_YEAR_SECONDS) gaps.push(`max-age is ${maxAge.toLocaleString('en-US')}s, below the recommended year`);
  if (!includeSubDomains) gaps.push('includeSubDomains is missing, so subdomains are unprotected');
  if (!preload) gaps.push('preload is missing, so the very first visit is still unprotected');

  return {
    id: 'hsts',
    category: 'transport',
    title: 'HTTP Strict Transport Security',
    status: 'warn',
    severity: 'medium',
    points: { earned, max: 10 },
    description: `HSTS is enabled but weaker than it should be: ${gaps.join('; ')}.`,
    evidence,
    remediation:
      'Move to `max-age=31536000; includeSubDomains; preload` once every subdomain serves HTTPS, then submit the domain to hstspreload.org.',
  };
}
