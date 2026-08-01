#!/usr/bin/env node
/**
 * Sweeps `updated:` front-matter across docs/ and reports anything older than
 * the threshold.
 *
 * Deliberately NOT part of `npm run validate`. Broken contracts block a deploy;
 * stale docs are a nag. Wiring this into the deploy gate would teach everyone to
 * bump a date to ship, which is how the dates stop meaning anything.
 */

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, relative } from 'node:path';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const STALE_AFTER_DAYS = Number.parseInt(process.env.RADAR_DOCS_STALE_DAYS ?? '90', 10);

function* walk(dir) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) yield* walk(full);
    else if (name.endsWith('.md')) yield full;
  }
}

const now = Date.now();
const stale = [];
const undated = [];

for (const file of walk(join(repoRoot, 'docs'))) {
  const source = readFileSync(file, 'utf8');
  const match = /^updated:\s*(\d{4}-\d{2}-\d{2})/m.exec(source);
  const name = relative(repoRoot, file);

  // Decisions are immutable by design and templates are never "current".
  if (name.includes('DECISIONS') || name.endsWith('_TEMPLATE.md') || name.endsWith('TEMPLATE.md')) continue;

  if (match === null) {
    undated.push(name);
    continue;
  }
  const ageDays = Math.floor((now - Date.parse(match[1])) / 86_400_000);
  if (ageDays > STALE_AFTER_DAYS) stale.push({ name, ageDays });
}

if (undated.length > 0) {
  console.log(`docs-staleness: ${undated.length} file(s) with no "updated:" front-matter`);
  for (const name of undated) console.log(`  ${name}`);
}

if (stale.length > 0) {
  console.log(`\ndocs-staleness: ${stale.length} file(s) older than ${STALE_AFTER_DAYS} days`);
  for (const entry of stale.sort((a, b) => b.ageDays - a.ageDays)) {
    console.log(`  ${entry.name} — ${entry.ageDays} days`);
  }
}

if (undated.length === 0 && stale.length === 0) {
  console.log(`docs-staleness: ok — everything within ${STALE_AFTER_DAYS} days`);
}

// Always exits 0. This warns; it never blocks.
