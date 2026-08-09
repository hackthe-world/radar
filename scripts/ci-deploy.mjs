#!/usr/bin/env node
/**
 * The deploy command Cloudflare Workers Builds runs.
 *
 * It exists because `wrangler deploy` does not know what a git branch is. Only
 * `--env` changes the target, so a single dashboard field cannot express "this
 * branch goes here and that branch goes there". Put the rule in git instead,
 * where it can be reviewed and diffed.
 *
 *   master        →  wrangler deploy                 production traffic moves
 *   beta          →  wrangler deploy --env staging   staging traffic moves
 *   anything else →  wrangler versions upload        a preview URL, no traffic
 *
 * **Production takes no `--env`.** It is the top-level `name` in wrangler.toml,
 * not an `[env.*]` block. `--env production` would not deploy production — it
 * would invent `hacktheworld-radar-production`, a Worker with no routes, no D1
 * and no secrets, and leave the real one serving whatever it served before.
 *
 * Both failures this guards against have already happened here:
 *
 * 1. **Deploying too much.** On 2026-08-04 the deploy command was a bare
 *    `npx wrangler deploy`, which reads the top-level `name` in wrangler.toml —
 *    production — no matter which branch triggered the build. Five pushes shipped
 *    unreviewed code to real users in forty minutes. Two manual rollbacks.
 *
 * 2. **Deploying nothing.** The fix for (1) was to build `master` only. That
 *    made branch pushes silent: on 2026-08-06 three pushes to `beta` produced no
 *    staging version at all, and `staging.radar.hackthe.world` served two-day-old
 *    code while everyone read the green push as "it is on staging now". A branch
 *    that deploys nowhere is not safe, it is just quiet.
 *
 * Fails closed: an unknown or missing branch uploads a version rather than
 * deploying one. Guessing wrong in that direction costs a preview URL nobody
 * visits. Guessing wrong in the other direction serves a stranger's scan from
 * unreviewed code.
 */

import { spawnSync } from 'node:child_process';

/**
 * Which branch moves which environment's traffic, and what to call it.
 *
 * `env: null` means the top-level wrangler.toml config — production. Everything
 * else passes `--env <name>`. A branch absent from this map gets a version
 * upload and no traffic, deliberately: adding an environment should be an edit
 * to this table in a reviewed commit, not a dashboard field nobody can diff.
 */
const TRAFFIC_BRANCHES = new Map([
  ['master', { label: 'production', env: '' }],
  ['beta', { label: 'staging', env: 'staging' }],
]);

/** Set by Workers Builds on every build. Absent when a human runs this. */
const branch = (process.env.WORKERS_CI_BRANCH ?? '').trim();
const inWorkersBuilds = process.env.WORKERS_CI === '1' || process.env.WORKERS_CI === 'true';

if (!inWorkersBuilds) {
  console.error(
    [
      'ci-deploy: refusing to run outside Cloudflare Workers Builds.',
      '',
      'This script moves production traffic. It is the build system\'s deploy',
      'command, not a local one. Production ships by pushing master.',
      '',
      'If you genuinely need to deploy a non-production environment by hand:',
      '  npx wrangler deploy --env staging',
    ].join('\n'),
  );
  process.exit(1);
}

const target = TRAFFIC_BRANCHES.get(branch);

// Production passes `--env=` — the empty environment, stated rather than
// implied. wrangler warns when several environments exist and none was named,
// then deploys the top level regardless; saying it out loud means a typo in the
// environment name fails instead of quietly becoming production.
const args = target
  ? ['wrangler', 'deploy', `--env=${target.env}`]
  : ['wrangler', 'versions', 'upload'];

console.log(
  target
    ? `ci-deploy: branch "${branch}" deploys ${target.label} — traffic will move.`
    : `ci-deploy: branch "${branch || '(unknown)'}" is not a deploy branch — uploading a version only, no traffic will move.`,
);

if (target?.env === 'staging') {
  // Migrations are deliberately not part of a deploy (DECISIONS/0005). Staging
  // has its own D1, so a branch carrying a migration deploys fine and then 500s
  // on the missing column. Say so here, where someone is reading build output.
  console.log('ci-deploy: staging has its own database. If this branch adds a migration, run `npm run db:migrate:staging`.');
}

const result = spawnSync('npx', args, { stdio: 'inherit', shell: process.platform === 'win32' });

if (result.error) {
  console.error(`ci-deploy: could not run ${args.join(' ')} — ${result.error.message}`);
  process.exit(1);
}
process.exit(result.status ?? 1);
