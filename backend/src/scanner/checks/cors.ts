/**
 * CORS configuration check. Worth 5 base points.
 *
 * Radar sends a throwaway `Origin` header and looks at what comes back. The
 * dangerous combination is a reflected origin together with
 * `Access-Control-Allow-Credentials: true` — that lets any site read
 * authenticated responses from this one.
 */

import type { ScanContext } from '../context.js';
import type { Evidence, Finding } from '../types.js';

export function checkCors(context: ScanContext): Finding {
  const observation = context.cors;

  if (observation === null) {
    return {
      id: 'cors',
      category: 'cors',
      title: 'CORS configuration',
      status: 'info',
      severity: 'info',
      points: { earned: 0, max: 5 },
      description: 'Radar could not complete the cross-origin probe, so CORS behaviour is unknown.',
      evidence: [],
      remediation: null,
    };
  }

  const { probedOrigin, allowOrigin, allowCredentials, allowMethods } = observation;
  const credentialsAllowed = allowCredentials?.trim().toLowerCase() === 'true';
  const reflectsProbe = allowOrigin?.trim().toLowerCase() === probedOrigin.toLowerCase();
  const isWildcard = allowOrigin?.trim() === '*';

  const evidence: Evidence[] = [{ label: 'Origin sent', value: probedOrigin }];
  if (allowOrigin !== null) evidence.push({ label: 'Access-Control-Allow-Origin', value: allowOrigin });
  if (allowCredentials !== null) evidence.push({ label: 'Access-Control-Allow-Credentials', value: allowCredentials });
  if (allowMethods !== null) evidence.push({ label: 'Access-Control-Allow-Methods', value: allowMethods });

  if (allowOrigin === null) {
    return {
      id: 'cors',
      category: 'cors',
      title: 'CORS configuration',
      status: 'pass',
      severity: 'info',
      points: { earned: 5, max: 5 },
      description:
        'The site sent no Access-Control-Allow-Origin header in response to an unknown origin, so other sites cannot read its responses from a browser.',
      evidence,
      remediation: null,
    };
  }

  if (reflectsProbe && credentialsAllowed) {
    return {
      id: 'cors',
      category: 'cors',
      title: 'CORS configuration',
      status: 'fail',
      severity: 'critical',
      points: { earned: 0, max: 5 },
      description:
        'The site reflects any Origin it is given and allows credentials with it. Any website a signed-in visitor opens can read this site’s authenticated responses on their behalf.',
      evidence,
      remediation:
        'Never reflect the Origin header. Check the incoming origin against an explicit allowlist and echo it back only on a match; return no CORS headers otherwise.',
    };
  }

  if (isWildcard && credentialsAllowed) {
    return {
      id: 'cors',
      category: 'cors',
      title: 'CORS configuration',
      status: 'fail',
      severity: 'high',
      points: { earned: 0, max: 5 },
      description:
        'Access-Control-Allow-Origin is `*` while credentials are allowed. Browsers reject this combination, so the CORS setup is both permissive in intent and broken in practice.',
      evidence,
      remediation: 'Pick one: a wildcard origin with no credentials, or an explicit origin allowlist with credentials.',
    };
  }

  if (reflectsProbe) {
    return {
      id: 'cors',
      category: 'cors',
      title: 'CORS configuration',
      status: 'warn',
      severity: 'medium',
      points: { earned: 2, max: 5 },
      description:
        'The site reflects whatever Origin it receives. Credentials are not allowed, so cookies are not exposed, but any site can still read responses that are public only by accident.',
      evidence,
      remediation: 'Replace origin reflection with an explicit allowlist.',
    };
  }

  if (isWildcard) {
    return {
      id: 'cors',
      category: 'cors',
      title: 'CORS configuration',
      status: 'pass',
      severity: 'info',
      points: { earned: 4, max: 5 },
      description:
        'Access-Control-Allow-Origin is `*` without credentials. That is the correct pattern for genuinely public content, though it does mean every response here is readable by any site.',
      evidence,
      remediation: 'If any response on this host is not meant to be public, narrow the header to an explicit allowlist.',
    };
  }

  return {
    id: 'cors',
    category: 'cors',
    title: 'CORS configuration',
    status: 'pass',
    severity: 'info',
    points: { earned: 5, max: 5 },
    description: `The site returned a fixed Access-Control-Allow-Origin (${allowOrigin}) rather than echoing the origin Radar sent. That is an allowlist, which is what you want.`,
    evidence,
    remediation: null,
  };
}
