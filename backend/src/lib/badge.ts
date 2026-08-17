/**
 * Shields-style SVG grade badges.
 *
 * Rendered here rather than fetched from shields.io because a badge in someone
 * else's README is a request *they* are responsible for: pulling it through a
 * third party would put an outage we do not control inside a page we asked
 * people to embed, and would tell that third party which repositories read
 * Radar. Two rounded rectangles and a text node is not worth a dependency.
 */

import type { Grade } from '../scanner/types.js';

/**
 * Grades Radar will publish a badge for.
 *
 * A badge is a thing its owner chose to embed, so it may only ever be good
 * news. Anything below this floor renders "unrated" — never a D, never an F.
 * Radar is not in the business of handing people a widget that shames whoever
 * installed it, and a badge that could turn into an accusation overnight is a
 * badge nobody sane would paste into a README in the first place.
 */
const PUBLISHABLE: ReadonlySet<string> = new Set<Grade>(['S+', 'S', 'A', 'B']);

/** Acid for the top two, progressively cooler down the ladder. */
const GRADE_COLOUR: Record<string, string> = {
  'S+': '#8bd400',
  S: '#8bd400',
  A: '#9bc93a',
  B: '#b0b93f',
};

const UNRATED_COLOUR = '#6a6f68';
const LABEL_BG = '#24292e';

/** Rough advance width for the badge's 11px sans — good enough to centre text. */
function textWidth(text: string): number {
  let width = 0;
  for (const character of text) {
    if ('iIl.:1'.includes(character)) width += 3.2;
    else if ('fjrt'.includes(character)) width += 4.4;
    else if ('MWmw'.includes(character)) width += 9.6;
    else if (character === character.toUpperCase() && character !== character.toLowerCase()) width += 7.6;
    else width += 6.4;
  }
  return Math.ceil(width);
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export interface BadgeInput {
  /** Left-hand label. Always "radar" so the mark is what people recognise. */
  label: string;
  /** Right-hand value: a grade, or "unrated". */
  value: string;
  colour: string;
  /** Read by screen readers and by anyone hovering the image. */
  title: string;
}

export function renderBadge(input: BadgeInput): string {
  const padding = 9;
  const labelWidth = textWidth(input.label) + padding * 2;
  const valueWidth = textWidth(input.value) + padding * 2;
  const total = labelWidth + valueWidth;
  const height = 20;

  const label = escapeXml(input.label);
  const value = escapeXml(input.value);
  const title = escapeXml(input.title);

  // The 0.35 opacity black text offset by a pixel is the shields.io shadow
  // trick: it keeps light-on-colour text legible against every background a
  // README might use, without shipping a font.
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${total}" height="${height}" role="img" aria-label="${title}">
<title>${title}</title>
<linearGradient id="s" x2="0" y2="100%"><stop offset="0" stop-color="#fff" stop-opacity=".7"/><stop offset=".1" stop-color="#aaa" stop-opacity=".1"/><stop offset=".9" stop-color="#000" stop-opacity=".3"/><stop offset="1" stop-color="#000" stop-opacity=".5"/></linearGradient>
<clipPath id="r"><rect width="${total}" height="${height}" rx="3" fill="#fff"/></clipPath>
<g clip-path="url(#r)">
<rect width="${labelWidth}" height="${height}" fill="${LABEL_BG}"/>
<rect x="${labelWidth}" width="${valueWidth}" height="${height}" fill="${input.colour}"/>
<rect width="${total}" height="${height}" fill="url(#s)"/>
</g>
<g fill="#fff" text-anchor="middle" font-family="Verdana,DejaVu Sans,Geneva,sans-serif" font-size="11">
<text x="${labelWidth / 2}" y="15" fill="#010101" fill-opacity=".35">${label}</text>
<text x="${labelWidth / 2}" y="14">${label}</text>
<text x="${labelWidth + valueWidth / 2}" y="15" fill="#010101" fill-opacity=".35">${value}</text>
<text x="${labelWidth + valueWidth / 2}" y="14">${value}</text>
</g>
</svg>`;
}

/** The badge for a host Radar has graded well. */
export function gradeBadge(host: string, grade: Grade, score: number): string {
  return renderBadge({
    label: 'radar',
    value: grade,
    colour: GRADE_COLOUR[grade] ?? UNRATED_COLOUR,
    title: `Radar security grade for ${host}: ${grade} (${score}/100)`,
  });
}

/**
 * The badge for everything else — never scanned, scan failed, or graded below
 * the floor. One badge for all three on purpose: distinguishing "we have never
 * seen this site" from "we graded it a D" would turn the endpoint into an
 * oracle for a grade its owner did not publish.
 */
export function unratedBadge(host: string): string {
  return renderBadge({
    label: 'radar',
    value: 'unrated',
    colour: UNRATED_COLOUR,
    title: `${host} has no published Radar grade`,
  });
}

export function isPublishableGrade(grade: string): boolean {
  return PUBLISHABLE.has(grade);
}
