#!/usr/bin/env node
/**
 * Build the 1200x630 social card.
 *
 * A generator, not a hand-made file, for the same reason the pricing table is
 * built from `/api/catalogue`: the card repeats the hero's headline and check
 * count, and a PNG somebody exported once will still say the old number a year
 * after the copy changed. Run it whenever `content/home.json` changes:
 *
 *   node scripts/build-og-image.mjs
 *
 * Renders SVG through sharp's librsvg, which does real text layout — so this
 * needs no font files of its own and no browser. Output is PNG because that is
 * what every card renderer handles without surprises.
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
const TEXT = '#f4f5f3';
const MUTED = '#a5aaa4';
const PANEL = '#060908';
const LINE = '#516900';

const SANS = "'Segoe UI Variable Display','Segoe UI',Inter,Arial,sans-serif";
const MONO = "'Cascadia Code',Consolas,'Liberation Mono',monospace";

/** SVG has five reserved characters and no tolerance for any of them. */
const esc = (value) =>
  String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]);

const hero = content.hero;
// The card repeats the hero's own words rather than inventing a second pitch.
const headline = [hero.firstLine, hero.firstAccent, `${hero.secondLine} ${hero.secondAccent}`];
// Only the first authored line. Joining both and truncating produced "…and
// highlight…" — a card that cuts off mid-word reads as broken, not as teaser.
// The subhead is written as two independently readable lines, so use one.
const subline = hero.bodyFirstLine.replace(/[.\s]+$/, '') + '.';

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}">
  <rect width="${WIDTH}" height="${HEIGHT}" fill="${INK}"/>

  <!-- Wordmark -->
  <text x="72" y="104" font-family="${SANS}" font-size="46" font-weight="900" letter-spacing="2" fill="${TEXT}">RADAR<tspan fill="${ACID}">°</tspan></text>

  <!-- Headline, the hero's three lines -->
  <text x="72" y="248" font-family="${SANS}" font-size="70" font-weight="800" letter-spacing="-3" fill="${TEXT}">${esc(headline[0])}</text>
  <text x="72" y="326" font-family="${SANS}" font-size="70" font-weight="800" letter-spacing="-3" fill="${ACID}">${esc(headline[1])}</text>
  <text x="72" y="404" font-family="${SANS}" font-size="70" font-weight="800" letter-spacing="-3" fill="${TEXT}">${esc(hero.secondLine)} <tspan fill="${ACID}">${esc(hero.secondAccent)}</tspan></text>
  <rect x="72" y="428" width="430" height="6" fill="${ACID}"/>

  <!-- One line of substance, taken from the hero subhead -->
  <text x="72" y="502" font-family="${SANS}" font-size="25" fill="${MUTED}">${esc(subline)}</text>

  <!-- Domain, so a card seen out of context still says where it came from -->
  <text x="72" y="566" font-family="${MONO}" font-size="24" fill="${ACID}">radar.hackthe.world</text>

  <!-- Terminal card: the brand's one recognisable shape -->
  <g transform="translate(772, 176)">
    <rect x="0" y="0" width="356" height="278" rx="16" fill="${PANEL}" stroke="${LINE}" stroke-width="1.5"/>
    <line x1="0" y1="52" x2="356" y2="52" stroke="#202720" stroke-width="1.5"/>
    <circle cx="28" cy="26" r="7" fill="#ff4d4d"/>
    <circle cx="52" cy="26" r="7" fill="#ffc400"/>
    <circle cx="76" cy="26" r="7" fill="#35c95a"/>
    <text x="178" y="33" font-family="${MONO}" font-size="15" fill="${MUTED}" text-anchor="middle">RADAR</text>

    <text x="26" y="94" font-family="${MONO}" font-size="15" fill="${ACID}">radar@HackTheWorld:~$</text>
    <text x="26" y="122" font-family="${MONO}" font-size="15" fill="${MUTED}">${esc(hero.commandName)}</text>

    <text x="26" y="172" font-family="${MONO}" font-size="15" fill="${TEXT}">HTTPS Enforced</text>
    <text x="330" y="172" font-family="${MONO}" font-size="15" fill="${ACID}" text-anchor="end">OK</text>
    <text x="26" y="202" font-family="${MONO}" font-size="15" fill="${TEXT}">Content Security Policy</text>
    <text x="330" y="202" font-family="${MONO}" font-size="15" fill="#ffd60a" text-anchor="end">WARN</text>

    <line x1="26" y1="224" x2="330" y2="224" stroke="#394039" stroke-width="1.5"/>
    <text x="26" y="256" font-family="${MONO}" font-size="15" fill="${MUTED}">Overall Grade</text>
    <rect x="286" y="234" width="44" height="30" rx="5" fill="none" stroke="#475447" stroke-width="1.5"/>
    <text x="308" y="256" font-family="${SANS}" font-size="21" font-weight="900" fill="${ACID}" text-anchor="middle">B</text>
  </g>
</svg>`;

mkdirSync(dirname(out), { recursive: true });
const info = await sharp(Buffer.from(svg)).png({ compressionLevel: 9 }).toFile(out);
console.log(`build-og-image: wrote web/public/og.png — ${info.width}x${info.height}, ${Math.round(info.size / 1024)}KB`);
