#!/usr/bin/env node
/**
 * Deploy this branch's Worker.
 *
 * There is nothing to choose. `wrangler.toml` on this branch describes exactly
 * one Worker — `hacktheworld-radar-staging` on `staging.radar.hackthe.world`
 * against `radar-db-staging` — and no wrangler environments at all. So
 * `wrangler deploy` has a single possible target and no flag can redirect it.
 *
 * That is the whole design, and it replaced a guard that tried to do the same
 * job with a branch check and an `--env` table. The guard was the weaker idea:
 * it depended on somebody typing the sanctioned command, while a bare
 * `wrangler deploy` sat right there reading a config that could still name
 * another Worker. Take the other Worker out of the file and the mistake stops
 * being possible rather than merely discouraged.
 *
 * The branch check below is therefore a courtesy, not the boundary. It catches
 * "I am on a feature branch and did not mean to publish this to a shared
 * hostname". If it ever disagrees with the config file, the config file wins,
 * because the config file is what wrangler actually reads.
 */

import { spawnSync } from 'node:child_process';

/** The branch whose contents this hostname is supposed to be serving. */
const BRANCH = 'beta';

const head = spawnSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { encoding: 'utf8' });
const branch = head.status === 0 ? head.stdout.trim() : '';

if (branch !== BRANCH) {
  console.error(`deploy: you are on "${branch || '(unknown)'}", not "${BRANCH}".

staging.radar.hackthe.world serves "${BRANCH}". Deploying from here publishes
whatever is in this working tree to a hostname other people read.

  git switch ${BRANCH} && git pull && npm run deploy

Pass --force if you know that is what you want.`);
  if (!process.argv.includes('--force')) process.exit(1);
  console.warn('deploy: --force given, continuing off-branch.\n');
}

const status = spawnSync('git', ['status', '--porcelain'], { encoding: 'utf8' });
if (status.status === 0 && status.stdout.trim() !== '') {
  console.warn('deploy: WARNING — uncommitted changes. The deploy serves what is on disk, not what is committed.\n');
}

console.log('deploy: hacktheworld-radar-staging -> staging.radar.hackthe.world\n');

const result = spawnSync('npx', ['wrangler', 'deploy'], {
  stdio: 'inherit',
  shell: process.platform === 'win32',
});

if (result.error) {
  console.error(`deploy: could not run wrangler — ${result.error.message}`);
  process.exit(1);
}
process.exit(result.status ?? 1);
