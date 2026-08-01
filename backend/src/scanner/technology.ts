/**
 * Technology detection from public HTTP responses only.
 *
 * Deliberately conservative: Radar reports what a server volunteered, never a
 * guess. A wrong "you are running WordPress 5.2" in a security report is worse
 * than saying nothing.
 */

import type { ScanContext } from './context.js';
import { header } from './context.js';
import type { TechnologyProfile } from './types.js';

interface Signature {
  name: string;
  /** Header name → substring that must appear (case-insensitive). */
  header?: { name: string; contains: string };
  /** Header that only needs to exist. */
  headerPresent?: string;
  /** Substring in the response body. */
  bodyContains?: string;
}

const CDN_SIGNATURES: Signature[] = [
  { name: 'Cloudflare', headerPresent: 'CF-Ray' },
  { name: 'Fastly', header: { name: 'X-Served-By', contains: 'cache-' } },
  { name: 'Akamai', headerPresent: 'X-Akamai-Transformed' },
  { name: 'Amazon CloudFront', header: { name: 'Via', contains: 'cloudfront' } },
  { name: 'Sucuri', headerPresent: 'X-Sucuri-ID' },
  { name: 'Bunny CDN', headerPresent: 'CDN-PullZone' },
  { name: 'KeyCDN', header: { name: 'Server', contains: 'keycdn' } },
];

const HOSTING_SIGNATURES: Signature[] = [
  { name: 'Vercel', headerPresent: 'X-Vercel-Id' },
  { name: 'Netlify', header: { name: 'Server', contains: 'netlify' } },
  { name: 'Cloudflare Pages/Workers', header: { name: 'Server', contains: 'cloudflare' } },
  { name: 'GitHub Pages', header: { name: 'Server', contains: 'github.com' } },
  { name: 'Shopify', headerPresent: 'X-Shopid' },
  { name: 'Amazon S3', header: { name: 'Server', contains: 'amazons3' } },
  { name: 'Heroku', header: { name: 'Via', contains: 'vegur' } },
  { name: 'Squarespace', header: { name: 'Server', contains: 'squarespace' } },
  { name: 'WP Engine', headerPresent: 'X-Wpe-Backend' },
];

const FRAMEWORK_SIGNATURES: Signature[] = [
  { name: 'Next.js', headerPresent: 'X-Nextjs-Cache' },
  { name: 'Next.js', bodyContains: '/_next/static/' },
  { name: 'Nuxt', bodyContains: '__NUXT__' },
  { name: 'SvelteKit', bodyContains: '__sveltekit' },
  { name: 'Astro', bodyContains: 'astro-island' },
  { name: 'Gatsby', bodyContains: '___gatsby' },
  { name: 'Remix', bodyContains: '__remixContext' },
  { name: 'WordPress', bodyContains: '/wp-content/' },
  { name: 'Drupal', headerPresent: 'X-Drupal-Cache' },
  { name: 'Laravel', headerPresent: 'X-Laravel-Session' },
  { name: 'Ruby on Rails', headerPresent: 'X-Runtime' },
  { name: 'ASP.NET', headerPresent: 'X-AspNet-Version' },
  { name: 'Express', header: { name: 'X-Powered-By', contains: 'express' } },
  { name: 'PHP', header: { name: 'X-Powered-By', contains: 'php' } },
];

function matches(signature: Signature, context: ScanContext, body: string): boolean {
  if (signature.headerPresent !== undefined) {
    return header(context, signature.headerPresent) !== null;
  }
  if (signature.header !== undefined) {
    const value = header(context, signature.header.name);
    return value !== null && value.toLowerCase().includes(signature.header.contains.toLowerCase());
  }
  if (signature.bodyContains !== undefined) {
    return body.includes(signature.bodyContains);
  }
  return false;
}

function firstMatch(signatures: Signature[], context: ScanContext, body: string): string | null {
  for (const signature of signatures) {
    if (matches(signature, context, body)) return signature.name;
  }
  return null;
}

export function detectTechnology(context: ScanContext): TechnologyProfile {
  // Only the first 200 KiB is scanned for body signatures — every marker used
  // here appears in the document head or the first script tags.
  const body = context.https.body?.slice(0, 200_000) ?? '';

  const frameworks: string[] = [];
  for (const signature of FRAMEWORK_SIGNATURES) {
    if (matches(signature, context, body) && !frameworks.includes(signature.name)) {
      frameworks.push(signature.name);
    }
  }

  return {
    server: header(context, 'Server'),
    cdn: firstMatch(CDN_SIGNATURES, context, body),
    hosting: firstMatch(HOSTING_SIGNATURES, context, body),
    frameworks,
  };
}
