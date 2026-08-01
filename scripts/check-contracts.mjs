#!/usr/bin/env node
/**
 * Contract check: every file in docs/SPEC/FEATURES and docs/SPEC/ENTITIES must
 * declare `tests:` front-matter, and every path it lists must exist and be
 * non-empty.
 *
 * A feature spec that claims to be tested by a file nobody wrote is worse than
 * no spec — it is a spec that lies. Exits non-zero on any broken binding.
 */

import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const SPEC_DIRS = ['docs/SPEC/FEATURES', 'docs/SPEC/ENTITIES'];

/** Minimal front-matter reader: `key: value` and `key:\n  - item` lists. */
function frontMatter(source) {
  if (!source.startsWith('---')) return null;
  const end = source.indexOf('\n---', 3);
  if (end === -1) return null;

  const block = source.slice(3, end);
  const result = {};
  let currentListKey = null;

  for (const rawLine of block.split('\n')) {
    const line = rawLine.replace(/\s+$/, '');
    if (line.trim() === '') continue;

    const listItem = /^\s+-\s+(.*)$/.exec(line);
    if (listItem !== null && currentListKey !== null) {
      result[currentListKey].push(listItem[1].trim());
      continue;
    }

    const pair = /^([A-Za-z_][\w-]*):\s*(.*)$/.exec(line);
    if (pair === null) continue;
    const [, key, value] = pair;
    if (value === '') {
      result[key] = [];
      currentListKey = key;
    } else {
      result[key] = value.trim();
      currentListKey = null;
    }
  }
  return result;
}

const problems = [];
let checked = 0;

for (const dir of SPEC_DIRS) {
  const absolute = join(repoRoot, dir);
  if (!existsSync(absolute)) {
    problems.push(`${dir} does not exist`);
    continue;
  }

  for (const name of readdirSync(absolute)) {
    if (!name.endsWith('.md') || name === '_TEMPLATE.md') continue;
    const relative = `${dir}/${name}`;
    const meta = frontMatter(readFileSync(join(absolute, name), 'utf8'));

    if (meta === null) {
      problems.push(`${relative}: no front-matter block`);
      continue;
    }
    if (!('updated' in meta)) problems.push(`${relative}: missing "updated" front-matter`);

    const tests = meta.tests;
    if (tests === undefined) {
      problems.push(`${relative}: missing "tests:" front-matter`);
      continue;
    }
    const paths = Array.isArray(tests) ? tests : [tests];
    if (paths.length === 0) {
      problems.push(`${relative}: "tests:" is empty`);
      continue;
    }

    for (const testPath of paths) {
      checked += 1;
      const target = join(repoRoot, testPath);
      if (!existsSync(target)) {
        problems.push(`${relative}: tests path does not exist — ${testPath}`);
      } else if (statSync(target).size === 0) {
        problems.push(`${relative}: tests path is empty — ${testPath}`);
      }
    }
  }
}

if (problems.length > 0) {
  console.error('check-contracts: broken contract bindings.\n');
  for (const problem of problems) console.error(`  ${problem}`);
  process.exit(1);
}

console.log(`check-contracts: ok — ${checked} test bindings resolve`);
