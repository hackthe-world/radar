#!/usr/bin/env node
/**
 * Build the 1200x630 social card.
 *
 * A generator, not a hand-made file, for the same reason the pricing table is
 * built from `/api/catalogue`: the card repeats the hero's headline, the
 * terminal's own rows, and the site's own pitch line, and a PNG somebody
 * exported once will still say the old number a year after the copy changed.
 * Run it whenever `content/home.json` changes:
 *
 *   node scripts/build-og-image.mjs
 *
 * Renders SVG through sharp's librsvg, which does real text layout — so this
 * needs no font files of its own and no browser. Output is PNG because that is
 * what every card renderer handles without surprises.
 *
 * Everything on the card is read from `content/home.json`. Nothing here invents
 * a second pitch: the headline is `hero`, the panel is `terminal` row for row,
 * and the line under the headline is `benefits.title` — the bluntest sentence
 * the site already says out loud.
 */

import { readFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import sharp from 'sharp';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const content = JSON.parse(readFileSync(join(repoRoot, 'content/home.json'), 'utf8'));
const out = join(repoRoot, 'web/public/og.png');

const WIDTH = 1200;
const HEIGHT = 630;

const INK = '#050706';
const ACID = '#b8ff00';
const WARN = '#ffd60a';
const TEXT = '#f4f5f3';
const MUTED = '#a5aaa4';
const PANEL = '#060908';
const LINE = '#516900';
const HAIRLINE = '#202720';

const SANS = "'Segoe UI Variable Display','Segoe UI',Inter,Arial,sans-serif";
const MONO = "'Cascadia Code',Consolas,'Liberation Mono',monospace";

/** SVG has five reserved characters and no tolerance for any of them. */
const esc = (value) =>
  String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]);

const hero = content.hero;
const terminal = content.terminal;

/**
 * Break one authored sentence into two card lines.
 *
 * The site's pitch line is two sentences that answer each other ("Shipping fast
 * is fine. Shipping blind is not."), and the break belongs at the full stop —
 * setting it as one long line throws away the rhythm the sentence was written
 * for. Anything that is not two sentences falls back to a balanced word wrap,
 * so re-writing the copy cannot produce a card with a line running off the edge.
 */
function twoLines(sentence) {
  const parts = sentence.match(/[^.!?]+[.!?]*/g)?.map((part) => part.trim()).filter(Boolean) ?? [];
  if (parts.length === 2) return parts;

  const words = sentence.split(/\s+/);
  const half = Math.ceil(sentence.length / 2);
  let first = '';
  let index = 0;
  while (index < words.length && (first.length + words[index].length) <= half) {
    first += (first === '' ? '' : ' ') + words[index];
    index += 1;
  }
  return [first, words.slice(index).join(' ')].filter((line) => line.length > 0);
}

const [pitchFirst, pitchSecond] = twoLines(content.benefits.title);

// The full URL with its scheme, because a card is read at thumbnail size on
// somebody else's timeline. `radar.hackthe.world` is a string; the whole thing
// set in a filled block is somewhere to go.
const url = content.card.url;

/** Statuses carry meaning through colour in the product, so they do here too. */
const statusColour = (status) => (/^ok$/i.test(status) ? ACID : WARN);

// ---- Terminal panel geometry ------------------------------------------------
// Roughly twice the area of the panel this card used to carry. At the old size
// the rows were unreadable in a timeline preview, which made the one element
// that shows what Radar actually does purely decorative.
const PANEL_X = 664;
const PANEL_Y = 110;
const PANEL_W = 480;
const PANEL_H = 482;
const PAD = 28;
const RIGHT = PANEL_W - PAD;

const ROW_TOP = 174;
const ROW_STEP = 46;

const rows = terminal.rows
  .map((row, index) => {
    const baseline = ROW_TOP + index * ROW_STEP;
    const rule =
      index < terminal.rows.length - 1
        ? `<line x1="${PAD}" y1="${baseline + 14}" x2="${RIGHT}" y2="${baseline + 14}" stroke="${HAIRLINE}" stroke-width="1.5"/>`
        : '';
    return `<text x="${PAD}" y="${baseline}" font-family="${MONO}" font-size="17" fill="${TEXT}">${esc(row.title)}</text>
    <text x="${RIGHT}" y="${baseline}" font-family="${MONO}" font-size="17" fill="${statusColour(row.status)}" text-anchor="end">${esc(row.status)}</text>
    ${rule}`;
  })
  .join('\n    ');

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}">
  <defs>
    <!-- Depth behind the panel. Flat black across 1200x630 is what made the old
         card read as a slide rather than as a product. -->
    <radialGradient id="glow" cx="0.5" cy="0.5" r="0.5">
      <stop offset="0" stop-color="${ACID}" stop-opacity="0.13"/>
      <stop offset="0.55" stop-color="${ACID}" stop-opacity="0.04"/>
      <stop offset="1" stop-color="${ACID}" stop-opacity="0"/>
    </radialGradient>
  </defs>

  <rect width="${WIDTH}" height="${HEIGHT}" fill="${INK}"/>
  <ellipse cx="904" cy="351" rx="430" ry="350" fill="url(#glow)"/>

  <!-- Wordmark -->
  <text x="72" y="104" font-family="${SANS}" font-size="46" font-weight="900" letter-spacing="2" fill="${TEXT}">RADAR<tspan fill="${ACID}">°</tspan></text>

  <!-- Headline, the hero's own three lines -->
  <text x="72" y="232" font-family="${SANS}" font-size="70" font-weight="800" letter-spacing="-3" fill="${TEXT}">${esc(hero.firstLine)}</text>
  <text x="72" y="310" font-family="${SANS}" font-size="70" font-weight="800" letter-spacing="-3" fill="${ACID}">${esc(hero.firstAccent)}</text>
  <text x="72" y="388" font-family="${SANS}" font-size="70" font-weight="800" letter-spacing="-3" fill="${TEXT}">${esc(hero.secondLine)} <tspan fill="${ACID}">${esc(hero.secondAccent)}</tspan></text>
  <rect x="72" y="412" width="430" height="6" fill="${ACID}"/>

  <!-- The site's own pitch, set as the two sentences it was written as. The
       second is brighter than the first because that is where the line turns. -->
  <text x="72" y="472" font-family="${SANS}" font-size="27" font-weight="600" fill="${MUTED}">${esc(pitchFirst)}</text>
  <text x="72" y="508" font-family="${SANS}" font-size="27" font-weight="600" fill="${TEXT}">${esc(pitchSecond)}</text>

  <!-- Somewhere to go, set as a block rather than a line of small text -->
  <rect x="72" y="536" width="426" height="56" rx="28" fill="${ACID}"/>
  <text x="285" y="573" font-family="${MONO}" font-size="22" font-weight="700" fill="${INK}" text-anchor="middle">${esc(url)}</text>

  <!-- Terminal panel: the brand's one recognisable shape, at a size a timeline
       preview can actually read -->
  <g transform="translate(${PANEL_X}, ${PANEL_Y})">
    <rect x="0" y="0" width="${PANEL_W}" height="${PANEL_H}" rx="18" fill="${PANEL}" stroke="${LINE}" stroke-width="1.5"/>
    <line x1="0" y1="56" x2="${PANEL_W}" y2="56" stroke="${HAIRLINE}" stroke-width="1.5"/>
    <circle cx="30" cy="29" r="7.5" fill="#ff4d4d"/>
    <circle cx="56" cy="29" r="7.5" fill="#ffc400"/>
    <circle cx="82" cy="29" r="7.5" fill="#35c95a"/>
    <text x="${PANEL_W / 2}" y="35" font-family="${MONO}" font-size="16" fill="${MUTED}" text-anchor="middle">${esc(terminal.title)}</text>

    <text x="${PAD}" y="96" font-family="${MONO}" font-size="17" fill="${ACID}">${esc(terminal.prompt)}</text>
    <text x="${PAD}" y="124" font-family="${MONO}" font-size="17" fill="${MUTED}">${esc(terminal.command)}</text>

    ${rows}

    <line x1="${PAD}" y1="384" x2="${RIGHT}" y2="384" stroke="#394039" stroke-width="1.5"/>
    <text x="${PAD}" y="418" font-family="${MONO}" font-size="16" fill="${MUTED}">${esc(terminal.gradeLabel)}</text>
    <text x="${PAD}" y="446" font-family="${MONO}" font-size="16" fill="${TEXT}">${esc(terminal.scoreLabel)} ${esc(terminal.score)}</text>

    <!-- Filled, not outlined. The grade is the payoff of the whole panel. -->
    <rect x="${RIGHT - 78}" y="396" width="78" height="56" rx="10" fill="${ACID}"/>
    <text x="${RIGHT - 39}" y="438" font-family="${SANS}" font-size="34" font-weight="900" fill="${INK}" text-anchor="middle">${esc(terminal.grade)}</text>
  </g>
</svg>`;

mkdirSync(dirname(out), { recursive: true });
const info = await sharp(Buffer.from(svg)).png({ compressionLevel: 9 }).toFile(out);
console.log(`build-og-image: wrote web/public/og.png — ${info.width}x${info.height}, ${Math.round(info.size / 1024)}KB`);
