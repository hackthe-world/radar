/**
 * Scan target validation — the SSRF boundary.
 *
 * Radar fetches URLs supplied by anonymous users from Cloudflare's network. If
 * this file is wrong, Radar becomes a request-forgery proxy. Everything here is
 * a denylist applied *after* normalisation, and the only allowed ports are the
 * default web ports.
 *
 * Known limitation (see docs/ENGINEERING/GOTCHAS.md): a public hostname can
 * resolve to a private address after this check runs. Workers' fetch does not
 * expose the resolved address, so we cannot close that hole here. It is
 * mitigated by the fact that Workers egress carries no privileged network
 * position — there is no internal network for a rebind to reach.
 */

import { ApiError } from '../lib/errors.js';

const ALLOWED_PROTOCOLS = new Set(['http:', 'https:']);
const ALLOWED_PORTS = new Set(['', '80', '443']);

const BLOCKED_HOST_SUFFIXES = [
  '.localhost',
  '.local',
  '.internal',
  '.intranet',
  '.corp',
  '.home',
  '.lan',
  '.test',
  '.example',
  '.invalid',
  '.onion',
];

const BLOCKED_HOSTS = new Set([
  'localhost',
  'metadata.google.internal',
  'metadata.goog',
  'instance-data',
]);

export interface ScanTarget {
  /** Exactly what the user typed, trimmed. Echoed back in the report. */
  input: string;
  /** Normalised https origin Radar scans. */
  url: string;
  /** Lowercased hostname without port. */
  host: string;
}

function invalid(message: string): ApiError {
  return new ApiError('invalid_target', message);
}

function isBlockedIpv4(host: string): boolean {
  const octets = host.split('.');
  if (octets.length !== 4) return false;
  const parts = octets.map((part) => Number.parseInt(part, 10));
  if (parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false;
  const [a, b] = parts as [number, number, number, number];
  if (a === 0 || a === 10 || a === 127) return true; // this-network, private, loopback
  if (a === 169 && b === 254) return true; // link-local, incl. cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // private
  if (a === 192 && b === 168) return true; // private
  if (a === 192 && b === 0) return true; // IETF protocol assignments
  if (a === 100 && b >= 64 && b <= 127) return true; // carrier-grade NAT
  if (a >= 224) return true; // multicast + reserved
  return false;
}

function isBlockedIpv6(host: string): boolean {
  const address = host.replace(/^\[|\]$/g, '').toLowerCase();
  if (!address.includes(':')) return false;
  if (address === '::' || address === '::1') return true; // unspecified, loopback
  if (address.startsWith('fe80')) return true; // link-local
  if (address.startsWith('fc') || address.startsWith('fd')) return true; // unique local
  if (address.startsWith('::ffff:')) return true; // IPv4-mapped — re-entry vector
  return false;
}

/**
 * Turn user input into a target Radar is willing to fetch.
 * Throws `ApiError('invalid_target')` with a message safe to show the user.
 */
export function parseScanTarget(rawInput: string): ScanTarget {
  const input = rawInput.trim();
  if (input.length === 0) throw invalid('Enter a domain to scan.');
  if (input.length > 255) throw invalid('That URL is too long to scan.');
  if (/[\s<>"'\\]/.test(input)) throw invalid('That does not look like a valid domain.');

  const withProtocol = /^[a-z][a-z0-9+.-]*:\/\//i.test(input) ? input : `https://${input}`;

  let parsed: URL;
  try {
    parsed = new URL(withProtocol);
  } catch {
    throw invalid('That does not look like a valid domain.');
  }

  if (!ALLOWED_PROTOCOLS.has(parsed.protocol)) {
    throw invalid('Radar can only scan http and https addresses.');
  }
  if (!ALLOWED_PORTS.has(parsed.port)) {
    throw invalid('Radar only scans the standard web ports (80 and 443).');
  }
  if (parsed.username !== '' || parsed.password !== '') {
    throw invalid('Remove the credentials from the URL before scanning.');
  }

  const host = parsed.hostname.toLowerCase().replace(/\.$/, '');
  if (host.length === 0) throw invalid('That does not look like a valid domain.');

  if (BLOCKED_HOSTS.has(host) || BLOCKED_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix))) {
    throw invalid('Radar cannot scan internal or reserved hostnames.');
  }
  if (isBlockedIpv4(host) || isBlockedIpv6(host)) {
    throw invalid('Radar cannot scan private or reserved IP addresses.');
  }
  // A bare hostname with no dot is either an intranet name or a typo.
  if (!host.includes('.') && !host.includes(':')) {
    throw invalid('Enter a full domain, for example example.com.');
  }

  return {
    input,
    url: `https://${parsed.host}/`,
    host,
  };
}
