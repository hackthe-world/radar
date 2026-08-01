#!/usr/bin/env node
/**
 * Drift check: every route registered in the Worker must appear in
 * docs/SPEC/API.md, and every endpoint documented there must exist in code.
 *
 * Exits non-zero on a mismatch. Chained into `npm run validate`, so a deploy
 * cannot ship an endpoint nobody wrote down or a doc for one that was deleted.
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');

/** Pull the router chain out of the Worker entry point without importing it. */
function routesFromCode() {
  const source = readFileSync(join(repoRoot, 'backend/src/index.ts'), 'utf8');
  const chain = source.slice(source.indexOf('export const router'), source.indexOf(';', source.indexOf('export const router')));
  const routes = new Set();
  const pattern = /\.(get|post|delete|patch|put)\(\s*'([^']+)'/g;
  let match;
  while ((match = pattern.exec(chain)) !== null) {
    routes.add(`${match[1].toUpperCase()} ${match[2]}`);
  }
  return routes;
}

/** Pull `### METHOD /path` headings out of the API contract. */
function routesFromDocs() {
  const source = readFileSync(join(repoRoot, 'docs/SPEC/API.md'), 'utf8');
  const routes = new Set();
  const pattern = /^###\s+(GET|POST|DELETE|PATCH|PUT)\s+(\/\S+)/gm;
  let match;
  while ((match = pattern.exec(source)) !== null) {
    routes.add(`${match[1]} ${match[2]}`);
  }
  return routes;
}

const code = routesFromCode();
const docs = routesFromDocs();

if (code.size === 0) {
  console.error('check-surfaces: found no routes in backend/src/index.ts — the parser or the router shape changed.');
  process.exit(1);
}

const undocumented = [...code].filter((route) => !docs.has(route));
const orphaned = [...docs].filter((route) => !code.has(route));

if (undocumented.length > 0 || orphaned.length > 0) {
  console.error('check-surfaces: docs/SPEC/API.md and the router disagree.\n');
  for (const route of undocumented) console.error(`  in code, not documented:  ${route}`);
  for (const route of orphaned) console.error(`  documented, not in code:  ${route}`);
  console.error('\nUpdate docs/SPEC/API.md, or remove the route.');
  process.exit(1);
}

console.log(`check-surfaces: ok — ${code.size} routes match docs/SPEC/API.md`);
