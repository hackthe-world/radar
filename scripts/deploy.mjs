#!/usr/bin/env node
/**
 * The only sanctioned way to deploy Radar by hand.
 *
 * Radar has exactly two Workers and they must never be able to touch each
 * other's traffic, data or hostname:
 *
 *   hacktheworld-radar          radar.hackthe.world          radar-db
 *   hacktheworld-radar-staging  staging.radar.hackthe.world  radar-db-staging
 *
 * wrangler cannot enforce that on its own. `wrangler deploy` reads the
 * top-level config and moves production traffic no matter which branch you are
 * standing on — it has no concept of a branch at all. So the branch check lives
 * here, and it is the reason this file exists.
 *
 * On 2026-08-06 a hand deploy put staging's environment onto production's name.
 * The production Worker came back with ENVIRONMENT=staging, PUBLIC_BASE_URL
 * pointing at staging, its D1 binding swapped to radar-db-staging, its SELF
 * binding pointing at the staging Worker, and staging.radar.hackthe.world
 * attached to it as a custom domain. radar.hackthe.world had no custom domain
 * left, so the public site stopped resolving — which is the only reason real
 * users did not spend the afternoon writing scans into the staging database.
 * `keep_vars = true` hid half of it, because the production-only vars survived
 * and made the Worker look correctly configured at a glance.
 *
 * Refusing is cheap. A deploy that does not happen costs a command; a deploy
 * that happens to the wrong Worker costs the afternoon that produced this file.
 */

import { spawnSync } from 'node:child_process';

/** Which branch is allowed to move which Worker, and how wrangler is told. */
const TARGETS = new Map([
  // `--env=""` is not decoration. With more than one environment defined,
  // a bare `wrangler deploy` warns that no target was specified and then
  // deploys the top level anyway. Naming the empty environment turns an
  // implicit default into a stated intent, and makes a mistyped `--env` fail
  // loudly instead of silently landing on production.
  ['production', { branch: 'master', worker: 'hacktheworld-radar', host: 'radar.hackthe.world', args: ['--env='] }],
  ['staging', { branch: 'beta', worker: 'hacktheworld-radar-staging', host: 'staging.radar.hackthe.world', args: ['--env', 'staging'] }],
]);

const requested = process.argv[2];
const target = TARGETS.get(requested ?? '');

if (target === undefined) {
  console.error(`deploy: expected "production" or "staging", got ${requested ? `"${requested}"` : 'nothing'}.

  npm run deploy:production   master -> hacktheworld-radar
  npm run deploy:staging      beta   -> hacktheworld-radar-staging`);
  process.exit(1);
}

const head = spawnSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { encoding: 'utf8' });
if (head.status !== 0) {
  console.error('deploy: could not read the current git branch. Refusing to guess which Worker you meant.');
  process.exit(1);
}
const branch = head.stdout.trim();

if (branch !== target.branch) {
  console.error(`deploy: refusing to deploy ${requested} from "${branch}".

${target.worker} ships from "${target.branch}" and nowhere else. You are on "${branch}".

  git switch ${target.branch} && git pull && npm run deploy:${requested}

If "${branch}" genuinely holds what ${target.host} should serve, merge it into
${target.branch} first. That is what the branch is for — the review happens in the
merge, not in the deploy.`);
  process.exit(1);
}

// Dirty tree is a warning, not a refusal: an operator recovering an outage may
// need to deploy a fix that is not committed yet, and blocking that would make
// this script the thing standing between the site and being up. Say it loudly
// so nobody deploys a stray edit without noticing.
const status = spawnSync('git', ['status', '--porcelain'], { encoding: 'utf8' });
if (status.status === 0 && status.stdout.trim() !== '') {
  console.warn(`deploy: WARNING — uncommitted changes in the working tree. ${target.host} will serve exactly what is on disk, including anything you have not committed.\n`);
}

console.log(`deploy: ${branch} -> ${target.worker} (${target.host}). Traffic will move.\n`);

const result = spawnSync('npx', ['wrangler', 'deploy', ...target.args], {
  stdio: 'inherit',
  shell: process.platform === 'win32',
});

if (result.error) {
  console.error(`deploy: could not run wrangler — ${result.error.message}`);
  process.exit(1);
}
process.exit(result.status ?? 1);
