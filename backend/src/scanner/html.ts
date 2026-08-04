/**
 * Lightweight HTML extraction.
 *
 * Deliberately regex-based rather than a DOM parse. Radar only needs a handful
 * of tag attributes, the input is untrusted and possibly malformed, and nothing
 * here is ever re-serialised into a page — so a tolerant scan beats a strict
 * parser that throws on the broken markup real sites ship.
 */

export interface SubResource {
  /** "script" | "stylesheet" | "image" | "media" | "iframe" | "form" */
  kind: SubResourceKind;
  /** Raw src/href/action attribute exactly as authored. */
  raw: string;
  /** Absolute URL, or null when it could not be resolved. */
  absolute: string | null;
  /** True when the resource points at a different registrable host. */
  crossOrigin: boolean;
  /** Value of the `integrity` attribute, when present. */
  integrity: string | null;
  /** Value of the `crossorigin` attribute, when present. */
  crossOriginAttr: string | null;
}

export type SubResourceKind = 'script' | 'stylesheet' | 'image' | 'media' | 'iframe' | 'form';

export interface HtmlFacts {
  subResources: SubResource[];
  /** `content` of `<meta http-equiv="content-security-policy">`, if any. */
  metaCsp: string | null;
  /** Directory paths derived from same-origin asset URLs, for listing probes. */
  assetDirectories: string[];
  /** True when the response looked like an auto-generated directory index. */
  looksLikeDirectoryIndex: boolean;
  generatorMeta: string | null;
}

const ATTRIBUTE_PATTERN = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*("[^"]*"|'[^']*'|[^\s"'>=`]+)/g;

function parseAttributes(tag: string): Map<string, string> {
  const attributes = new Map<string, string>();
  ATTRIBUTE_PATTERN.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = ATTRIBUTE_PATTERN.exec(tag)) !== null) {
    const name = match[1]?.toLowerCase();
    let value = match[2] ?? '';
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (name && !attributes.has(name)) attributes.set(name, value);
  }
  return attributes;
}

function absolutise(raw: string, baseUrl: string): string | null {
  const trimmed = raw.trim();
  if (trimmed === '' || trimmed.startsWith('#')) return null;
  if (/^(data|javascript|mailto|tel|blob|about):/i.test(trimmed)) return null;
  try {
    return new URL(trimmed, baseUrl).toString();
  } catch {
    return null;
  }
}

const DIRECTORY_INDEX_MARKERS = [
  '<title>index of /',
  'directory listing for',
  '<h1>index of /',
  '[to parent directory]',
];

export function extractHtmlFacts(html: string, baseUrl: string): HtmlFacts {
  const subResources: SubResource[] = [];
  let metaCsp: string | null = null;
  let generatorMeta: string | null = null;

  let baseHost = '';
  try {
    baseHost = new URL(baseUrl).host.toLowerCase();
  } catch {
    baseHost = '';
  }

  const push = (kind: SubResourceKind, raw: string, attributes: Map<string, string>): void => {
    const absolute = absolutise(raw, baseUrl);
    let crossOrigin = false;
    if (absolute !== null) {
      try {
        crossOrigin = new URL(absolute).host.toLowerCase() !== baseHost;
      } catch {
        crossOrigin = false;
      }
    }
    subResources.push({
      kind,
      raw: raw.trim(),
      absolute,
      crossOrigin,
      integrity: attributes.get('integrity') ?? null,
      crossOriginAttr: attributes.get('crossorigin') ?? null,
    });
  };

  const tagPattern = /<(script|link|img|iframe|source|audio|video|form|meta|base)\b([^>]*)>/gi;
  let match: RegExpExecArray | null;
  while ((match = tagPattern.exec(html)) !== null) {
    const tagName = (match[1] ?? '').toLowerCase();
    const attributes = parseAttributes(match[2] ?? '');

    switch (tagName) {
      case 'script': {
        const src = attributes.get('src');
        if (src) push('script', src, attributes);
        break;
      }
      case 'link': {
        const rel = (attributes.get('rel') ?? '').toLowerCase();
        const href = attributes.get('href');
        if (href && rel.split(/\s+/).includes('stylesheet')) push('stylesheet', href, attributes);
        break;
      }
      case 'img': {
        const src = attributes.get('src');
        if (src) push('image', src, attributes);
        break;
      }
      case 'source':
      case 'audio':
      case 'video': {
        const src = attributes.get('src');
        if (src) push('media', src, attributes);
        break;
      }
      case 'iframe': {
        const src = attributes.get('src');
        if (src) push('iframe', src, attributes);
        break;
      }
      case 'form': {
        const action = attributes.get('action');
        if (action) push('form', action, attributes);
        break;
      }
      case 'meta': {
        const httpEquiv = (attributes.get('http-equiv') ?? '').toLowerCase();
        const name = (attributes.get('name') ?? '').toLowerCase();
        if (httpEquiv === 'content-security-policy') {
          metaCsp = attributes.get('content') ?? null;
        }
        if (name === 'generator') {
          generatorMeta = attributes.get('content') ?? null;
        }
        break;
      }
      default:
        break;
    }
  }

  const assetDirectories = collectAssetDirectories(subResources, baseHost);
  const lowered = html.slice(0, 4096).toLowerCase();
  const looksLikeDirectoryIndex = DIRECTORY_INDEX_MARKERS.some((marker) => lowered.includes(marker));

  return { subResources, metaCsp, assetDirectories, looksLikeDirectoryIndex, generatorMeta };
}

/**
 * Same-origin directories that actually host assets on this page. Probing these
 * keeps the directory-listing check tied to paths the site already advertises
 * rather than guessing at a wordlist.
 */
function collectAssetDirectories(subResources: SubResource[], baseHost: string): string[] {
  const directories = new Set<string>();
  for (const resource of subResources) {
    if (resource.absolute === null || resource.crossOrigin) continue;
    try {
      const url = new URL(resource.absolute);
      if (url.host.toLowerCase() !== baseHost) continue;
      const segments = url.pathname.split('/').filter((segment) => segment.length > 0);
      if (segments.length < 2) continue; // "/app.js" has no directory worth probing
      directories.add(`${url.origin}/${segments.slice(0, -1).join('/')}/`);
    } catch {
      continue;
    }
  }
  return [...directories].slice(0, 3);
}
