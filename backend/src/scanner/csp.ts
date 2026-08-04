/**
 * Content-Security-Policy parsing.
 *
 * Kept separate from the CSP checks because both the "is it present" and the
 * "is it any good" check need the same parse, and the clickjacking check needs
 * `frame-ancestors` from it too.
 */

export interface ParsedCsp {
  raw: string;
  /** Directive name (lowercased) → source list, in authored order. */
  directives: Map<string, string[]>;
}

export function parseCsp(raw: string): ParsedCsp {
  const directives = new Map<string, string[]>();
  for (const segment of raw.split(';')) {
    const tokens = segment.trim().split(/\s+/).filter((token) => token.length > 0);
    if (tokens.length === 0) continue;
    const name = (tokens[0] as string).toLowerCase();
    // First declaration wins, matching browser behaviour on duplicates.
    if (!directives.has(name)) directives.set(name, tokens.slice(1));
  }
  return { raw, directives };
}

/** Source list for `name`, falling back to `default-src` where the spec does. */
export function effectiveSources(csp: ParsedCsp, name: string): string[] | null {
  const direct = csp.directives.get(name);
  if (direct !== undefined) return direct;
  const fallbackApplies = FALLS_BACK_TO_DEFAULT_SRC.has(name);
  if (!fallbackApplies) return null;
  return csp.directives.get('default-src') ?? null;
}

const FALLS_BACK_TO_DEFAULT_SRC = new Set([
  'script-src',
  'style-src',
  'img-src',
  'connect-src',
  'font-src',
  'media-src',
  'object-src',
  'frame-src',
  'worker-src',
  'manifest-src',
  'child-src',
]);

export function hasNonceOrHash(sources: string[]): boolean {
  return sources.some((source) => /^'(nonce-|sha(256|384|512)-)/i.test(source));
}

export function hasStrictDynamic(sources: string[]): boolean {
  return sources.some((source) => source.toLowerCase() === "'strict-dynamic'");
}

/** A source that matches any host, e.g. `*`, `https:`, `http://*`. */
export function isWildcardSource(source: string): boolean {
  const value = source.toLowerCase();
  return value === '*' || value === 'https:' || value === 'http:' || value === '*:*';
}

export interface CspWeakness {
  /** Stable id used as the evidence label. */
  id: string;
  directive: string;
  /** Points removed from the 10-point strength budget. */
  penalty: number;
  detail: string;
}

/**
 * Score CSP strength out of 10 by subtraction.
 *
 * `'unsafe-inline'` is not penalised when the same list carries a nonce or hash,
 * because browsers that understand nonces ignore `'unsafe-inline'` — that is the
 * documented backwards-compatibility pattern, not a mistake.
 */
export function evaluateCspStrength(csp: ParsedCsp): { score: number; weaknesses: CspWeakness[] } {
  const weaknesses: CspWeakness[] = [];
  const scriptSources = effectiveSources(csp, 'script-src');
  const styleSources = effectiveSources(csp, 'style-src');
  const objectSources = effectiveSources(csp, 'object-src');

  if (scriptSources === null) {
    weaknesses.push({
      id: 'no-script-src',
      directive: 'script-src',
      penalty: 3,
      detail: 'No script-src or default-src directive, so script loading is unrestricted.',
    });
  } else {
    const nonceProtected = hasNonceOrHash(scriptSources);
    const strictDynamic = hasStrictDynamic(scriptSources);

    if (scriptSources.some((s) => s.toLowerCase() === "'unsafe-inline'") && !nonceProtected) {
      weaknesses.push({
        id: 'unsafe-inline-script',
        directive: 'script-src',
        penalty: 4,
        detail: "script-src allows 'unsafe-inline', which permits injected inline scripts to run.",
      });
    }
    if (scriptSources.some((s) => s.toLowerCase() === "'unsafe-eval'")) {
      weaknesses.push({
        id: 'unsafe-eval',
        directive: 'script-src',
        penalty: 3,
        detail: "script-src allows 'unsafe-eval', which keeps eval() and its relatives available to injected code.",
      });
    }
    if (!strictDynamic && scriptSources.some(isWildcardSource)) {
      weaknesses.push({
        id: 'wildcard-script',
        directive: 'script-src',
        penalty: 3,
        detail: 'script-src uses a wildcard source, so scripts can be loaded from any host.',
      });
    }
    if (scriptSources.some((s) => s.toLowerCase() === 'data:')) {
      weaknesses.push({
        id: 'data-uri-script',
        directive: 'script-src',
        penalty: 2,
        detail: 'script-src allows data: URIs, a common way to smuggle script past a policy.',
      });
    }
    if (scriptSources.some((s) => s.toLowerCase().startsWith('http://'))) {
      weaknesses.push({
        id: 'insecure-script-source',
        directive: 'script-src',
        penalty: 2,
        detail: 'script-src lists a plain-http source, which can be tampered with in transit.',
      });
    }
  }

  if (styleSources !== null && styleSources.some(isWildcardSource)) {
    weaknesses.push({
      id: 'wildcard-style',
      directive: 'style-src',
      penalty: 1,
      detail: 'style-src uses a wildcard source.',
    });
  }

  if (objectSources === null || !objectSources.some((s) => s.toLowerCase() === "'none'")) {
    weaknesses.push({
      id: 'object-src-not-none',
      directive: 'object-src',
      penalty: 1,
      detail: "object-src is not set to 'none', leaving plugin content loadable.",
    });
  }

  if (!csp.directives.has('base-uri')) {
    weaknesses.push({
      id: 'no-base-uri',
      directive: 'base-uri',
      penalty: 1,
      detail: 'base-uri is not set, so an injected <base> tag can redirect relative script URLs.',
    });
  }

  const penalty = weaknesses.reduce((total, weakness) => total + weakness.penalty, 0);
  return { score: Math.max(0, 10 - penalty), weaknesses };
}
