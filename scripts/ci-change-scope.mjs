#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';

const SCOPES = {
  wiki: [
    'scripts/ci-domain-groups.test.mjs',
    'AGENTS.md',
    'AGENT_EDITING_RULES.md',
    '.copilot-instructions.md',
    '.github/copilot-instructions.md',
    'scripts/canon-integrity-check*.mjs',
    'scripts/canon-approved-decisions.test.mjs',
    'scripts/public-canon-disclosure.mjs',
    'scripts/prepare-pages-artifact.mjs',
    'scripts/canon-test-command.test.mjs',
    'scripts/verify-w81-archive*.py',
    'scripts/resolve-canon-prose-approval*.mjs',
    'scripts/wiki-lore-preservation-check*.mjs',
    'scripts/generate-related-wiki-paths.mjs',
    'scripts/generate-waterfront-deterministic-knowledge.mjs',
    'scripts/relationship-hints-related-wiki-paths.test.mjs',
    '**/*.html',
    'about/**',
    'api/**',
    'art/**',
    'assets/**',
    'brand-canon/**',
    'categories/**',
    'css/**',
    'data/**',
    'games/**',
    'img/**',
    'js/**',
    'lib/**',
    'og-templates/**',
    'shared/**',
    'snapshots/**',
    'wiki/**',
    'website-publish-payloads/**',
    'sam-wiki-publisher.py',
    'scripts/wiki-publish-staged-fs.cjs',
    'scripts/ci-domain-runner.mjs',
    '.github/workflows/ci.yml',
    '.github/workflows/wiki-ci.yml',
    'package.json',
    'package-lock.json',
  ],
  arcade: [
    'scripts/website-onboarding-entry.test.mjs',
    'art/btqm/**',
    'art/invaders/**',
    'css/game-fullscreen.css',
    'games/**',
    'game/nbg-*.js',
    'game/assets/audio/nbg-dark-industrial/**',
    'js/arcade/**',
    'js/game-fullscreen.js',
    'js/arcade-*.js',
    'battle-chamber/**',
    'avatar-builder-test.html',
    'moonboy-builder.html',
    'moonpet-game.html',
    'crypto-moonboy-pets-leaderboard.html',
    'how-to-play*.html',
    'workers/leaderboard-worker.js',
    // NBG replay and Championship Clout security boundaries require Arcade
    // regressions even when a PR changes ONLY a Worker or D1 source.
    'workers/leaderboard/nbg-london-*.js',
    'workers/leaderboard/deployment-entry.js',
    'workers/moonboys-api/championship/**',
    'workers/moonboys-api/telegram-group-membership.js',
    'workers/moonboys-api/worker-phase5-final.js',
    'workers/moonboys-api/migrations/*nbg_london*.sql',
    'workers/moonboys-api/migrations/*championship_clout*.sql',
    'workers/moonboys-api/schema.sql',
    'workers/moonboys-api/worker.js',
    'workers/moonboys-api/migrations/017_faction_season_lock.sql',
    'workers/moonboys-api/blocktopia/routes.js',
    'workers/moonboys-api/shared/faction-canon.js',
    'scripts/*arcade*',
    'scripts/*btqm*',
    'scripts/*blocktopia*',
    'scripts/*invaders*',
    'scripts/*leaderboard*',
    'scripts/nbg-london-*.test.mjs',
    'scripts/nbg-hd-render-contract.test.mjs',
    'scripts/nbg-audio-contract.test.mjs',
    'scripts/nbg-telegram-*.test.mjs',
    // Publishing safety must be tested even on gate-only PRs.
    'scripts/verify-nbg-pages-worker-course.mjs',
    'scripts/verify-nbg-pages-worker-course.test.mjs',
    'scripts/verify-nbg-group-gate-worker.mjs',
    'scripts/verify-nbg-group-gate-worker.test.mjs',
    '.github/workflows/pages.yml',
    'scripts/ci-change-scope.mjs',
    'scripts/*faction*',
    'scripts/*avatar-builder*',
    'scripts/competitive-arcade-bootstrap-gate.test.mjs',
    'scripts/identity-gate-auth-guard.test.mjs',
    'scripts/public-arcade-branding-regression.test.mjs',
    'scripts/telegram-hard-gate-runtime-contract.test.mjs',
    'scripts/ui-timer-ownership.test.mjs',
    'scripts/ci-domain-runner.mjs',
    '.github/workflows/ci.yml',
    'package.json',
    'package-lock.json',
  ],
  wax: [
    'data/**',
    'wiki/**',
    'js/**',
    'assets/**',
    'img/**',
    'gkniftyheads-incubator.html',
    'hubs.html',
    'articles.html',
    'scripts/*wax*',
    'scripts/*nft*',
    'scripts/*gkniftyheads*',
    'scripts/*noballgamess*',
    'scripts/*feed*',
    'scripts/ci-domain-runner.mjs',
    '.github/workflows/ci.yml',
    'package.json',
    'package-lock.json',
  ],
  visual: [
    'scripts/homepage-hero-parity.test.mjs',
    // Signed sandbox executes the Worker, its imported gameplay rules and SQL schema.
    'workers/moonboys-api/**',
    'workers/shared/**',
    'scripts/moonpet-*-fixture.mjs',
    'scripts/moonpet-sandbox*.mjs',
    'scripts/moonpet-browser-fixture.mjs',
    'scripts/moonpet-state-performance-fixture.mjs',
    'scripts/moonpet-audit-regression-fixture.mjs',
    'scripts/moonpet-pr3-fixture.mjs',
    'scripts/ci-change-scope.mjs',
    'scripts/moonpet-player-loop-browser.test.mjs',
    'scripts/sparky-goal-navigation-browser.test.mjs',
    'scripts/bible-loader-swarmsy-browser.test.mjs',
    'scripts/wiki-citation-preservation-browser.test.mjs',
    '**/*.html',
    'about/**',
    'api/**',
    'art/**',
    'assets/**',
    'battle-chamber/**',
    'categories/**',
    'css/**',
    'data/**',
    'games/**',
    'img/**',
    'js/**',
    'og-templates/**',
    'snapshots/**',
    'wiki/**',
    'workers/moonboys-api/worker.js',
    'workers/moonboys-api/routes/daily-digest.js',
    'scripts/*visual*',
    'scripts/avatar-builder-*',
    'scripts/portal-artwork.test.mjs',
    'scripts/right-rail-live-panels.test.mjs',
    'scripts/favicon-consistency.test.mjs',
    'scripts/anti-drift-check.mjs',
    'scripts/no-dead-placeholder-copy.mjs',
    'scripts/public-copy-trust-guard.test.mjs',
    'scripts/live-site-verify-static.test.mjs',
    'scripts/site-shell-parity-audit.mjs',
    'scripts/homepage-build-moonboy-hero.test.mjs',
    'scripts/ci-domain-runner.mjs',
    '.github/workflows/ci.yml',
    'package.json',
    'package-lock.json',
    'playwright.config.*',
  ],
  graph: [
    'scripts/resolve-canon-prose-approval*.mjs',
    'wiki/**',
    'brand-canon/**',
    'data/**',
    'js/**',
    'assets/**',
    'og-templates/**',
    'sitemap.xml',
    'index_stats.json',
    'sam-memory.json',
    'website-publish-payloads/**',
    'sam-wiki-publisher.py',
    'scripts/wiki-publish-staged-fs.cjs',
    'scripts/generate-publishing-surfaces.mjs',
    'scripts/graph-publishing-integrity.test.mjs',
    'scripts/ci-domain-runner.mjs',
    '.github/workflows/graph-publishing-integrity.yml',
    'package.json',
    'package-lock.json',
  ],
};

const scope = process.argv[2];
if (!SCOPES[scope]) {
  console.error(`Unknown CI change scope "${scope || ''}". Expected one of: ${Object.keys(SCOPES).join(', ')}`);
  process.exit(1);
}

function git(args) {
  return execFileSync('git', args, { encoding: 'utf8' }).trim();
}

function commitExists(sha) {
  if (!sha) return false;
  try {
    execFileSync('git', ['cat-file', '-e', `${sha}^{commit}`], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

function changedFiles() {
  if (process.env.CHANGED_FILES) {
    return process.env.CHANGED_FILES
      .split(/[\n,]/u)
      .map((file) => file.trim().replace(/\\/g, '/'))
      .filter(Boolean);
  }

  const base = process.env.BASE_SHA || '';
  const head = process.env.HEAD_SHA || 'HEAD';
  if (!commitExists(head)) return null;
  if (!commitExists(base)) return null;

  return git(['diff', '--name-only', base, head])
    .split('\n')
    .map((file) => file.trim().replace(/\\/g, '/'))
    .filter(Boolean);
}

function globToRegExp(pattern) {
  let source = '^';
  for (let index = 0; index < pattern.length; index++) {
    const char = pattern[index];
    const next = pattern[index + 1];
    if (char === '*' && next === '*') {
      const after = pattern[index + 2];
      if (after === '/') {
        source += '(?:.*/)?';
        index += 2;
      } else {
        source += '.*';
        index++;
      }
    } else if (char === '*') {
      source += '[^/]*';
    } else if ('\\^$+?.()|{}[]'.includes(char)) {
      source += `\\${char}`;
    } else {
      source += char;
    }
  }
  source += '$';
  return new RegExp(source, 'u');
}

const patterns = SCOPES[scope].map(globToRegExp);
const files = changedFiles();
const shouldRun = files === null || files.some((file) => patterns.some((pattern) => pattern.test(file)));

if (files === null) {
  console.log(`No reliable base/head SHA was available; running ${scope} checks.`);
} else if (shouldRun) {
  console.log(`${scope} change detected.`);
} else {
  console.log(`No ${scope} files changed; skipping ${scope} checks.`);
}

const outputPath = process.env.GITHUB_OUTPUT;
if (outputPath) {
  appendFileSync(outputPath, `should_run=${shouldRun ? 'true' : 'false'}\n`);
}

console.log(`should_run=${shouldRun ? 'true' : 'false'}`);
