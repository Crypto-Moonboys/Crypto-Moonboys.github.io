import { execFileSync } from 'node:child_process';
import { appendFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { deployWorker } from './deploy-worker-with-provenance.mjs';
import { normalizeD1StatementResult } from './verify-d1-production-migrations.mjs';

const workerDir = 'workers/moonboys-api';
const migrationDir = workerDir + '/migrations/';
const migrationName = /^\d{3,}_[a-z0-9_]+\.sql$/;
const sha = /^[a-f0-9]{40}$/;
const numericId = /^[1-9]\d*$/;
const workflow = '.github/workflows/cloudflare-pr-release.yml';
const frontendExclusions = [
  'games/block-topia/waterfront/',
  'scripts/block-topia-build-queue.cjs',
  'scripts/block-topia-build-queue.test.cjs',
  'css/my-moonboy.css',
  'my-moonboy.html',
  'scripts/my-moonboy-browser.test.mjs',
];
// These trusted, merged tools may differ from the historical release, but must
// match again between the validated checkout and live main.
const releaseTooling = [
  workflow,
  'scripts/cloudflare-pr-release.mjs',
  'scripts/cloudflare-pr-release.test.mjs',
  'scripts/deploy-worker-with-provenance.mjs',
];

function run(bin, args) {
  return execFileSync(bin, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim();
}

function git(...args) {
  return run('git', args);
}

function wrangler(...args) {
  return run('node_modules/.bin/wrangler', [...args, '--config', workerDir + '/wrangler.toml']);
}

function requireCheck(value, message) {
  if (!value) throw new Error(message);
}

export function plannedMigrations(files) {
  return files.flatMap(file => {
    if (!file.filename.startsWith(migrationDir) && !file.previous_filename?.startsWith(migrationDir)) return [];
    const name = file.filename.slice(migrationDir.length);
    requireCheck(file.status === 'added' && !file.previous_filename && migrationName.test(name),
      'D1 releases require new migration files. Add a forward migration to change existing schema.');
    return [name];
  }).sort();
}

export function pendingReleaseMigrations(inventory, applied, approved) {
  const pending = inventory.filter(name => !applied.includes(name)).sort();
  requireCheck(approved.every(name => inventory.includes(name)), 'A reviewed migration is missing from main.');
  requireCheck(pending.every(name => approved.includes(name)),
    'Production has pending migrations outside this PR. Reconcile the ledger before applying migrations.');
  return pending;
}

function checkedCommit() {
  const target = process.env.TARGET_COMMIT;
  requireCheck(sha.test(target ?? ''), 'Supply a full lowercase Git commit SHA.');
  return target;
}

function gh(endpoint, ...args) {
  return JSON.parse(run('gh', ['api', endpoint, ...args]));
}

export function requireRecoveryTree(merge, target, cwd = process.cwd(), historicalRecovery = true) {
  requireCheck(sha.test(merge) && sha.test(target), 'Recovery requires full Git commit SHAs.');
  const exclusions = historicalRecovery ? [...frontendExclusions, ...releaseTooling] : frontendExclusions;
  try {
    execFileSync('git', ['diff', '--quiet', '--no-ext-diff', '--no-textconv', '--no-renames', merge, target,
      '--', '.', ...exclusions.map(file => ':(top,literal,exclude)' + file)], { cwd, stdio: 'ignore' });
  } catch (error) {
    if (error.status !== 1) throw error;
    throw new Error('Current main changes files outside the recovery allowlist. Review and release those changes separately.');
  }
}

function requireDescendant(older, newer) {
  requireCheck(sha.test(older) && sha.test(newer), 'Compare full Git commit SHAs.');
  if (older === newer) return;
  const comparison = gh(`repos/{owner}/{repo}/compare/${older}...${newer}?per_page=1`);
  requireCheck(comparison.status === 'ahead' && comparison.merge_base_commit?.sha === older,
    'Current main must descend from the reviewed release.');
}

function verifyAdvancedMain(approved, latest) {
  requireDescendant(approved, latest);
  requireRecoveryTree(approved, latest, process.cwd(), false);
}

export function matchesValidationRun(run, number, head) {
  return run.path?.split('@')[0] === workflow
    && ['pull_request_target', 'workflow_dispatch'].includes(run.event)
    && (run.event !== 'workflow_dispatch' || run.head_branch === 'main')
    && run.display_title === `Cloudflare validate PR #${number} ${head}`;
}

function requireSuccessfulValidation(pull, number, validationRun) {
  const endpoint = 'repos/{owner}/{repo}/actions';
  requireCheck(numericId.test(validationRun ?? ''), 'Supply a successful validation run ID.');
  const run = gh(endpoint + '/runs/' + validationRun);
  requireCheck(matchesValidationRun(run, number, pull.head.sha) && run.conclusion === 'success',
    'The run must be a successful validation for this PR and its reviewed head.');
  const jobs = gh(`${endpoint}/runs/${run.id}/attempts/${run.run_attempt}/jobs?per_page=100`);
  requireCheck(jobs.jobs.some(job => job.name === 'validate' && job.conclusion === 'success'),
    'The run must include a successful validate job.');
}

export function selectAutomaticPull(pulls, target, repository) {
  const matches = pulls.filter(pull => pull.merged_at && pull.merge_commit_sha === target
    && pull.base?.ref === 'main' && pull.base.repo?.full_name === repository
    && pull.head?.repo?.full_name === repository);
  requireCheck(matches.length === 1, 'Automatic release requires one same-repository PR merged to main.');
  return String(matches[0].number);
}

export function requireAutomaticPush(before, parent, checkout, target) {
  requireCheck(sha.test(before ?? '') && parent === before && checkout === target,
    'Automatic release requires a main push containing one merge or squash commit.');
}

function automaticPullNumber(target) {
  const checkout = git('rev-parse', 'HEAD');
  const parent = git('rev-parse', 'HEAD^1');
  requireAutomaticPush(process.env.PUSH_BEFORE, parent, checkout, target);
  const pulls = gh(`repos/{owner}/{repo}/commits/${target}/pulls?per_page=100`);
  return selectAutomaticPull(pulls, target, process.env.GITHUB_REPOSITORY);
}

function plan() {
  const { STAGE: stage, VALIDATION_RUN: validationRun, GITHUB_OUTPUT: output } = process.env;
  const target = checkedCommit();
  const automatic = process.env.GITHUB_EVENT_NAME === 'push';
  requireCheck(automatic || process.env.GITHUB_EVENT_NAME === 'workflow_dispatch', 'Unsupported release trigger.');
  requireCheck(process.env.GITHUB_REF === 'refs/heads/main', 'Run the release workflow from main.');
  const number = automatic ? automaticPullNumber(target) : process.env.PR_NUMBER;
  requireCheck(numericId.test(number ?? ''), 'Supply a pull request number.');
  requireCheck(stage === 'validate' || stage === 'release', 'Choose validate or release.');
  const pull = gh('repos/{owner}/{repo}/pulls/' + number);
  requireCheck(pull.base.ref === 'main' && (pull.state === 'open' || pull.merged),
    'The PR must target main and be open or merged.');
  requireCheck(Number.isInteger(pull.changed_files) && pull.changed_files <= 3000, 'The PR file list exceeds the GitHub limit.');
  const files = [];
  for (let page = 1; page <= Math.ceil(pull.changed_files / 100); page += 1) {
    files.push(...gh(`repos/{owner}/{repo}/pulls/${number}/files?per_page=100&page=${page}`));
  }
  requireCheck(files.length === pull.changed_files, 'Could not read the complete PR file list.');
  const migrations = plannedMigrations(files);
  if (stage === 'validate') {
    requireCheck(pull.head.sha === target, 'The PR head changed. Request validation for the latest SHA.');
  } else {
    const merge = pull.merge_commit_sha;
    const checkout = git('rev-parse', 'HEAD');
    requireCheck(pull.merged && sha.test(merge ?? ''), 'Release requires a merged PR.');
    requireCheck(checkout === target, 'Release requires a checkout at the requested main commit.');
    if (automatic) {
      requireCheck(merge === target, 'Automatic release requires the exact PR merge commit.');
      const changedMigrations = git('diff', '--name-only', '--no-renames', 'HEAD^1', 'HEAD', '--', migrationDir);
      const reviewedMigrations = migrations.map(name => migrationDir + name);
      requireCheck(changedMigrations === reviewedMigrations.join('\n'),
        'The merged D1 changes differ from the reviewed PR changes.');
    } else {
      if (merge !== target) {
        requireDescendant(merge, target);
        git('fetch', '--no-tags', '--depth=1', 'origin', merge);
        requireRecoveryTree(merge, target);
        if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY,
          `Manual recovery at \`${target}\` for reviewed merge \`${merge}\`. The Worker release files match.\n\n`);
      }
      requireSuccessfulValidation(pull, number, validationRun);
    }
    for (const name of migrations) {
      const file = files.find(entry => entry.filename === migrationDir + name);
      requireCheck(git('hash-object', migrationDir + name) === file.sha,
        'The merged migration differs from the reviewed PR file.');
    }
  }
  appendFileSync(output, `migrations=${migrations.join(',')}\n`);
  const summary = process.env.GITHUB_STEP_SUMMARY;
  if (summary) appendFileSync(summary, `## Cloudflare ${stage}\n\nPR #${number} · \`${target}\`\n\nD1 migrations in this PR: ${migrations.join(', ') || 'none'}\n`);
  if (summary && automatic && migrations.length) appendFileSync(summary,
    'Automatic deployment is paused. Use the manual validation and release workflow with explicit D1 approval.\n');
}

function queryD1(sql) {
  const payload = JSON.parse(wrangler('d1', 'execute', 'wikicoms', '--remote', '--command', sql, '--json'));
  return normalizeD1StatementResult(payload).results;
}

function ledger() {
  return queryD1('SELECT name FROM d1_migrations ORDER BY id').map(row => row.name);
}

function exportSchema(directory) {
  requireCheck(process.env.CLOUDFLARE_API_TOKEN && process.env.CLOUDFLARE_ACCOUNT_ID,
    'Set the D1 read token and Cloudflare account ID for migration validation.');
  mkdirSync(directory, { recursive: true });
  const snapshot = queryD1(`SELECT 'schema' AS section, sql AS value,
      CASE type WHEN 'table' THEN 0 WHEN 'view' THEN 1 WHEN 'index' THEN 2 ELSE 3 END AS rank,
      rowid AS position
    FROM sqlite_schema
    WHERE sql IS NOT NULL AND name NOT GLOB '_cf_*' AND name NOT GLOB 'sqlite_*'
    UNION ALL SELECT 'ledger', name, 4, id FROM d1_migrations
    ORDER BY rank, position`);
  const schema = snapshot.filter(row => row.section === 'schema').map(row => row.value);
  const applied = snapshot.filter(row => row.section === 'ledger').map(row => row.value);
  requireCheck(schema.length > 0 && [...schema, ...applied].every(value => typeof value === 'string'),
    'Could not read the D1 schema and migration ledger.');
  writeFileSync(path.join(directory, 'schema.sql'), schema.map(sql => sql + ';').join('\n'));
  writeFileSync(path.join(directory, 'ledger.json'), JSON.stringify(applied));
}

function migrationInputs() {
  const names = (process.env.RELEASE_MIGRATIONS || '').split(',').filter(Boolean);
  requireCheck(names.every(name => migrationName.test(name)) && new Set(names).size === names.length,
    'Invalid migration plan.');
  return names.sort();
}

function validateLocal(directory) {
  const state = path.join(process.env.RUNNER_TEMP ?? directory, 'cloudflare-pr-d1');
  const applied = JSON.parse(readFileSync(path.join(directory, 'ledger.json'), 'utf8'));
  const execute = file => wrangler('d1', 'execute', 'wikicoms', '--local', '--persist-to', state, '--file', file);
  execute(path.join(directory, 'schema.sql'));
  for (const name of migrationInputs().filter(name => !applied.includes(name))) {
    console.log('Validating migration ' + name);
    execute(migrationDir + name);
  }
}

function requireCurrentMain(expected) {
  requireCheck(git('branch', '--show-current') === 'main' && git('rev-parse', 'HEAD') === expected,
    'The checkout must be main at the approved merge commit.');
  requireCheck(git('status', '--porcelain') === '', 'Production release requires a clean checkout.');
  git('fetch', '--no-tags', 'origin', 'main:refs/remotes/origin/main');
  const latest = git('rev-parse', 'origin/main');
  if (latest !== expected) verifyAdvancedMain(expected, latest);
}

async function release() {
  const commit = checkedCommit();
  requireCheck(process.env.CLOUDFLARE_API_TOKEN && process.env.CLOUDFLARE_ACCOUNT_ID,
    'Configure the Cloudflare production environment token and account ID.');
  requireCurrentMain(commit);
  const approved = migrationInputs();
  const summary = process.env.GITHUB_STEP_SUMMARY;
  const inventory = readdirSync(migrationDir).filter(name => name.endsWith('.sql'));
  const pending = pendingReleaseMigrations(inventory, ledger(), approved);
  if (pending.length) {
    requireCheck(process.env.APPLY_D1 === 'true', 'Approve the D1 migrations explicitly before releasing.');
    requireCurrentMain(commit);
    console.log(wrangler('d1', 'migrations', 'apply', 'wikicoms', '--remote'));
    const applied = ledger();
    requireCheck(approved.every(name => applied.includes(name)), 'D1 did not record all reviewed migrations.');
  }
  if (summary && approved.length) appendFileSync(summary, `D1 ledger verified: ${approved.join(', ')}\n\n`);
  requireCurrentMain(commit);
  deployWorker('moonboys-api', { keepVars: true, verifyAdvancedMain });
  const origin = 'https://api.cryptomoonboys.com';
  for (let attempt = 0; attempt < 12; attempt += 1) {
    try {
      const [version, health] = await Promise.all(['/deployment-info', '/health'].map(route =>
        fetch(origin + route, { cache: 'no-store', signal: AbortSignal.timeout(5000) })));
      if (version.ok && health.ok && (await version.json()).commit === commit && (await health.json()).ok === true) {
        if (summary) appendFileSync(summary, `Live Worker health and provenance verified at \`${commit}\`.\n`);
        console.log('Live Worker verified at ' + commit);
        return;
      }
    } catch {
      // Version metadata can lag briefly while the deployment propagates.
    }
    await new Promise(resolve => setTimeout(resolve, 5000));
  }
  throw new Error('Deploy returned successfully, but live health and provenance could not be verified.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const [mode, directory] = process.argv.slice(2);
  if (mode === 'plan') plan();
  else if (mode === 'schema') exportSchema(directory);
  else if (mode === 'local') validateLocal(directory);
  else if (mode === 'release') await release();
  else throw new Error('Choose plan, schema, local or release.');
}
