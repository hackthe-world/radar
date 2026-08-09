#!/usr/bin/env node
/**
 * The deploy command Cloudflare Workers Builds runs on this branch.
 *
 * It no longer routes anything. `wrangler.toml` on this branch names one
 * Worker and defines no environments, so every path through this script —
 * every branch, every build, every mistake — lands on that one Worker and
 * cannot reach another.
 *
 * That is a deliberate reduction. This script used to hold a branch → `--env`
 * table, which meant a build could be pointed at the wrong Worker by getting
 * one string wrong, and a build command that ran `wrangler versions upload`
 * without an env uploaded to whatever the *top-level* name happened to be. On
 * a shared config that top-level name belonged to another Worker, so pushes to
 * this branch quietly stacked versions on it. Splitting the config per branch
 * removed the class of bug; the routing table went with it.
 *
 * Branch still decides one thing: whether traffic moves at all.
 */

import { spawnSync } from 'node:child_process';

/** The branch this Worker's hostname serves. Everything else is a rehearsal. */
const SERVING_BRANCH = 'beta';

const branch = (process.env.WORKERS_CI_BRANCH ?? '').trim();
const inWorkersBuilds = process.env.WORKERS_CI === '1' || process.env.WORKERS_CI === 'true';

if (!inWorkersBuilds) {
  console.error(
    [
      'ci-deploy: refusing to run outside Cloudflare Workers Builds.',
      '',
      "This is the build system's deploy command, not a local one.",
      'To deploy by hand:  npm run deploy',
    ].join('\n'),
  );
  process.exit(1);
}

// A version upload publishes nothing. It builds the code, proves it compiles
// and bundles, and parks it — traffic keeps flowing to whatever was already
// deployed. That is the right outcome for a branch nobody agreed to serve.
const movesTraffic = branch === SERVING_BRANCH;
const args = movesTraffic ? ['wrangler', 'deploy'] : ['wrangler', 'versions', 'upload'];

console.log(
  movesTraffic
    ? `ci-deploy: "${branch}" is this Worker's branch — deploying, traffic will move.`
    : `ci-deploy: "${branch || '(unknown)'}" is not "${SERVING_BRANCH}" — uploading a version only, no traffic will move.`,
);

console.log('ci-deploy: migrations are not part of a deploy. A branch that adds one needs `npm run db:migrate` run against this environment first.');

const result = spawnSync('npx', args, { stdio: 'inherit', shell: process.platform === 'win32' });

if (result.error) {
  console.error(`ci-deploy: could not run ${args.join(' ')} — ${result.error.message}`);
  process.exit(1);
}
process.exit(result.status ?? 1);
