#!/usr/bin/env node
/**
 * Anti-slop wall.
 *
 * Greps user-facing strings against docs/INTENT/banned-words.txt. Radar's whole
 * pitch is that it explains findings in plain language — the moment a report
 * says "leverage a robust solution to unlock synergies", the product is lying
 * about what it is.
 *
 * Scans the built frontend when one exists, plus the backend strings users
 * actually read (finding text, remediation, error messages).
 */

import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, relative } from 'node:path';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');

const SCAN_TARGETS = [
  // User-visible copy produced by the Worker.
  { dir: 'backend/src/scanner', extensions: ['.ts'] },
  { dir: 'backend/src/routes', extensions: ['.ts'] },
  { dir: 'backend/src/lib', extensions: ['.ts'] },
  // The frontend, once it exists. Built output is preferred because banned
  // strings can be assembled at build time.
  { dir: 'frontend', extensions: ['.html', '.js', '.css'], optional: true },
  { dir: 'dist', extensions: ['.html', '.js', '.css'], optional: true },
];

function loadBannedWords() {
  const path = join(repoRoot, 'docs/INTENT/banned-words.txt');
  if (!existsSync(path)) {
    console.error('check-banned-words: docs/INTENT/banned-words.txt is missing.');
    process.exit(1);
  }
  return readFileSync(path, 'utf8')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith('#'))
    .map((word) => word.toLowerCase());
}

function* walk(dir, extensions) {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name.startsWith('.')) continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) {
      yield* walk(full, extensions);
    } else if (extensions.some((extension) => name.endsWith(extension))) {
      yield full;
    }
  }
}

const banned = loadBannedWords();
const hits = [];

for (const target of SCAN_TARGETS) {
  const absolute = join(repoRoot, target.dir);
  if (!existsSync(absolute)) {
    if (target.optional) continue;
    console.error(`check-banned-words: ${target.dir} does not exist.`);
    process.exit(1);
  }

  for (const file of walk(absolute, target.extensions)) {
    const lines = readFileSync(file, 'utf8').split('\n');
    lines.forEach((line, index) => {
      // Comments explain code to developers; only shipped copy is policed.
      const trimmed = line.trim();
      if (trimmed.startsWith('*') || trimmed.startsWith('//') || trimmed.startsWith('/*')) return;

      const lowered = line.toLowerCase();
      for (const word of banned) {
        // Word-boundary match, so "seamless" does not fire on "seamlessly" only
        // by accident — and multi-word phrases still match literally.
        const pattern = new RegExp(`\\b${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
        if (pattern.test(lowered)) {
          hits.push({ file: relative(repoRoot, file), line: index + 1, word, text: trimmed.slice(0, 120) });
        }
      }
    });
  }
}

if (hits.length > 0) {
  console.error('check-banned-words: banned copy found in shipped strings.\n');
  for (const hit of hits) {
    console.error(`  ${hit.file}:${hit.line}  "${hit.word}"`);
    console.error(`    ${hit.text}`);
  }
  console.error('\nRewrite it, or change docs/INTENT/banned-words.txt if the rule is wrong.');
  process.exit(1);
}

console.log(`check-banned-words: ok — ${banned.length} terms checked, no hits`);
