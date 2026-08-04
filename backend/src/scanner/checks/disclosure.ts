/**
 * Information-disclosure checks. All informational — they carry no points, but
 * they are often the most actionable part of a report.
 */

import type { ScanContext } from '../context.js';
import { header } from '../context.js';
import type { Evidence, Finding } from '../types.js';

export function checkSecurityTxt(context: ScanContext): Finding {
  const observation = context.securityTxt;
  if (observation?.found) {
    return {
      id: 'security_txt',
      category: 'disclosure',
      title: 'security.txt',
      status: 'info',
      severity: 'info',
      points: { earned: 0, max: 0 },
      description: `A security.txt file is published at ${observation.path}, so researchers know where to report a vulnerability.`,
      evidence: [{ label: 'Path', value: observation.path ?? '/.well-known/security.txt' }],
      remediation: null,
    };
  }
  return {
    id: 'security_txt',
    category: 'disclosure',
    title: 'security.txt',
    status: 'info',
    severity: 'info',
    points: { earned: 0, max: 0 },
    description:
      'No security.txt file. Someone who finds a vulnerability here has no documented way to tell you, which usually means they tell someone else instead.',
    evidence: [],
    remediation:
      'Publish `/.well-known/security.txt` with at least a `Contact:` line and an `Expires:` date. See securitytxt.org for the format.',
  };
}

export function checkDirectoryListing(context: ScanContext): Finding {
  const listings = context.directoryListings;
  if (listings.length === 0) {
    return {
      id: 'directory_listing',
      category: 'disclosure',
      title: 'Directory listing',
      status: 'info',
      severity: 'info',
      points: { earned: 0, max: 0 },
      description: 'No directory index pages were found on the asset paths this page references.',
      evidence: [],
      remediation: null,
    };
  }
  return {
    id: 'directory_listing',
    category: 'disclosure',
    title: 'Directory listing',
    status: 'info',
    severity: 'medium',
    points: { earned: 0, max: 0 },
    description: `${listings.length} director${listings.length === 1 ? 'y returns' : 'ies return'} an automatic file index instead of a page. That publishes the full contents of the folder, including files nothing links to — backups, exports and drafts included.`,
    evidence: listings.map((url) => ({ label: 'Directory index', value: url })),
    remediation:
      'Turn off automatic indexing (`autoindex off` in nginx, `Options -Indexes` in Apache) or drop an empty index.html into each folder.',
  };
}

/** Header values specific enough to tell an attacker which exploit to reach for. */
const VERSIONED_VALUE = /\d+\.\d+/;

const DISCLOSURE_HEADERS = [
  'Server',
  'X-Powered-By',
  'X-AspNet-Version',
  'X-AspNetMvc-Version',
  'X-Generator',
  'X-Drupal-Cache',
  'X-Runtime',
  'X-Version',
];

export function checkServerDisclosure(context: ScanContext): Finding {
  const evidence: Evidence[] = [];
  let versionLeaked = false;

  for (const name of DISCLOSURE_HEADERS) {
    const value = header(context, name);
    if (value === null || value.trim() === '') continue;
    evidence.push({ label: name, value });
    if (VERSIONED_VALUE.test(value)) versionLeaked = true;
  }

  const generator = context.html?.generatorMeta ?? null;
  if (generator !== null) {
    evidence.push({ label: '<meta name="generator">', value: generator });
    if (VERSIONED_VALUE.test(generator)) versionLeaked = true;
  }

  if (evidence.length === 0) {
    return {
      id: 'server_disclosure',
      category: 'disclosure',
      title: 'Server and framework disclosure',
      status: 'info',
      severity: 'info',
      points: { earned: 0, max: 0 },
      description: 'The site does not advertise its server software or framework in response headers.',
      evidence: [],
      remediation: null,
    };
  }

  return {
    id: 'server_disclosure',
    category: 'disclosure',
    title: 'Server and framework disclosure',
    status: 'info',
    severity: versionLeaked ? 'low' : 'info',
    points: { earned: 0, max: 0 },
    description: versionLeaked
      ? 'Response headers name the server software and its exact version. That turns "find a vulnerability" into "look up this version", which is the whole first step of an attack.'
      : 'Response headers name the server software or framework. On its own this is low risk, but it narrows down which attacks are worth trying.',
    evidence,
    remediation: versionLeaked
      ? 'Strip version numbers from these headers. `server_tokens off` in nginx, `ServerTokens Prod` in Apache, `expose_php=Off` in PHP, and remove X-Powered-By at the proxy.'
      : 'Remove or generalise these headers at the edge if you do not need them.',
  };
}
