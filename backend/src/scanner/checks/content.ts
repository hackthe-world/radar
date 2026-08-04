/**
 * Page-content checks driven by the parsed HTML.
 *
 * Scored: mixed content (10 base points).
 * Informational: Subresource Integrity on third-party scripts and stylesheets.
 */

import type { ScanContext } from '../context.js';
import type { Evidence, Finding } from '../types.js';

/** Kinds a browser executes or applies — a tampered response here is code execution. */
const ACTIVE_KINDS = new Set(['script', 'stylesheet', 'iframe', 'form']);

export function checkMixedContent(context: ScanContext): Finding {
  if (!context.https.reachable || context.html === null) {
    return {
      id: 'mixed_content',
      category: 'content',
      title: 'Mixed-content protection',
      status: 'fail',
      severity: 'high',
      points: { earned: 0, max: 10 },
      description:
        'Radar could not read the page over HTTPS, so it cannot confirm the page loads all of its resources securely.',
      evidence: [],
      remediation: 'Serve the site over HTTPS first, then re-scan.',
    };
  }

  const insecure = context.html.subResources.filter(
    (resource) => resource.absolute !== null && resource.absolute.startsWith('http://'),
  );
  const active = insecure.filter((resource) => ACTIVE_KINDS.has(resource.kind));
  const passive = insecure.filter((resource) => !ACTIVE_KINDS.has(resource.kind));

  const evidence: Evidence[] = insecure.slice(0, 10).map((resource) => ({
    label: `<${resource.kind}> over http`,
    value: resource.raw,
  }));

  if (insecure.length === 0) {
    const upgradeInsecure = context.html.metaCsp?.includes('upgrade-insecure-requests') ?? false;
    return {
      id: 'mixed_content',
      category: 'content',
      title: 'Mixed-content protection',
      status: 'pass',
      severity: 'info',
      points: { earned: 10, max: 10 },
      description: upgradeInsecure
        ? 'Every resource on the page loads over HTTPS, and the policy upgrades any insecure request that slips in.'
        : 'Every script, stylesheet, image and frame on the page loads over HTTPS.',
      evidence: [],
      remediation: null,
    };
  }

  if (active.length > 0) {
    return {
      id: 'mixed_content',
      category: 'content',
      title: 'Mixed-content protection',
      status: 'fail',
      severity: 'critical',
      points: { earned: 0, max: 10 },
      description: `${active.length} active resource${active.length === 1 ? '' : 's'} (script, stylesheet, frame or form target) load over plain HTTP. Anyone on the network path can replace them and run their own code in the page. Browsers block most of these outright, so parts of the page are probably already broken.`,
      evidence,
      remediation:
        'Change these URLs to https:// — or protocol-relative — and add `upgrade-insecure-requests` to the CSP as a safety net.',
    };
  }

  return {
    id: 'mixed_content',
    category: 'content',
    title: 'Mixed-content protection',
    status: 'warn',
    severity: 'medium',
    points: { earned: 5, max: 10 },
    description: `${passive.length} passive resource${passive.length === 1 ? '' : 's'} (images or media) load over plain HTTP. Browsers usually still display them, but they can be swapped in transit and they break the padlock.`,
    evidence,
    remediation: 'Serve these over HTTPS and add `upgrade-insecure-requests` to the CSP.',
  };
}

export function checkSubresourceIntegrity(context: ScanContext): Finding {
  if (context.html === null) {
    return {
      id: 'subresource_integrity',
      category: 'content',
      title: 'Subresource Integrity',
      status: 'info',
      severity: 'info',
      points: { earned: 0, max: 0 },
      description: 'Radar could not read the page HTML, so third-party script integrity was not checked.',
      evidence: [],
      remediation: null,
    };
  }

  const thirdParty = context.html.subResources.filter(
    (resource) => (resource.kind === 'script' || resource.kind === 'stylesheet') && resource.crossOrigin,
  );

  if (thirdParty.length === 0) {
    return {
      id: 'subresource_integrity',
      category: 'content',
      title: 'Subresource Integrity',
      status: 'info',
      severity: 'info',
      points: { earned: 0, max: 0 },
      description: 'The page loads no third-party scripts or stylesheets, so there is nothing that needs an integrity hash.',
      evidence: [],
      remediation: null,
    };
  }

  const unprotected = thirdParty.filter((resource) => resource.integrity === null);
  const evidence: Evidence[] = thirdParty.slice(0, 10).map((resource) => ({
    label: resource.integrity === null ? `No integrity — ${resource.kind}` : `Protected — ${resource.kind}`,
    value: resource.absolute ?? resource.raw,
  }));

  if (unprotected.length === 0) {
    return {
      id: 'subresource_integrity',
      category: 'content',
      title: 'Subresource Integrity',
      status: 'info',
      severity: 'info',
      points: { earned: 0, max: 0 },
      description: `All ${thirdParty.length} third-party script${thirdParty.length === 1 ? '' : 's'} and stylesheet${thirdParty.length === 1 ? '' : 's'} carry an integrity hash, so a compromised CDN cannot swap them.`,
      evidence,
      remediation: null,
    };
  }

  return {
    id: 'subresource_integrity',
    category: 'content',
    title: 'Subresource Integrity',
    status: 'info',
    severity: 'low',
    points: { earned: 0, max: 0 },
    description: `${unprotected.length} of ${thirdParty.length} third-party script${thirdParty.length === 1 ? '' : 's'} and stylesheet${thirdParty.length === 1 ? '' : 's'} load without an integrity hash. If that host is compromised, whatever it serves runs with full access to this page. This is reported for awareness and does not affect the score.`,
    evidence,
    remediation:
      'Add `integrity="sha384-…" crossorigin="anonymous"` to each third-party tag, or self-host the file. Note that integrity hashes pin an exact version, so auto-updating CDN URLs cannot use them.',
  };
}
